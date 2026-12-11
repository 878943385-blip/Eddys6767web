/* =========================================================
   index.js —— 6767 小广场后端
   同时提供：静态页面 + 账号注册/登录（SQLite）+ 同屏状态同步 + 聊天
   只用 Node 内置模块，无第三方依赖。
   ========================================================= */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';

/* 在线位置只放内存：每 220ms 更新一次，落库太浪费 */
const presence = new Map();   // id -> { x, y, vx, facing, g, seen }
const ONLINE_WINDOW = 15000;  // 15s 没心跳就下线
const MAX_NAME = 10;

/* ---------------- 管理后台 ---------------- */
const ADMIN_KEY = String(process.env.ADMIN_KEY || '6767admin');
const ADMIN_TTL = 12 * 3600 * 1000;
const adminSessions = new Map();       // adminToken -> { ts, label }
const cmds = new Map();                // userId -> [ {type,...} ]
const revoked = new Map();             // 旧 token -> { reason, ts }：踢下线/封禁后给客户端一个说法
let announcement = { id: 0, text: '', ts: 0 };
let adminSeq = 0;

function adminOf(body) {
  const t = String((body && body.adminToken) || '');
  if (!t) return null;
  const s = adminSessions.get(t);
  if (!s) return null;
  if (Date.now() - s.ts > ADMIN_TTL) { adminSessions.delete(t); return null; }
  s.ts = Date.now();
  return s;
}

/* 管理员操作留痕 */
function audit(session, action, target, detail) {
  try { store.log(session ? session.label : 'admin', action, target, detail); } catch (e) { /* ignore */ }
  console.log('[admin]', action, target || '', detail || '');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

/* ---------------- 工具 ---------------- */
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  });
  res.end(body);
}

function readJson(req, limit) {
  return new Promise(function (resolve, reject) {
    let size = 0;
    const chunks = [];
    req.on('data', function (c) {
      size += c.length;
      if (size > (limit || 16384)) { reject(new Error('too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(new Error('bad_json')); }
    });
    req.on('error', reject);
  });
}

function hashPass(pass, salt) {
  return crypto.scryptSync(String(pass), salt, 32).toString('hex');
}
function newToken() { return crypto.randomBytes(24).toString('hex'); }
function newSalt() { return crypto.randomBytes(16).toString('hex'); }

function cleanName(raw) {
  const name = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (name.length < 1 || name.length > MAX_NAME) return null;
  return name;
}

function validPass(p) {
  const s = String(p == null ? '' : p);
  return s.length >= 4 && s.length <= 64;
}

/* 校验收到的 look，只允许已知字段，避免客户端塞任意对象
   上限要和前端 AV.MAX 对齐，否则新加的发型/鞋子会被截断 */
const LOOK_MAX = { skin: 4, hair: 8, hairColor: 10, outfit: 23, acc: 17, pattern: 5, shoe: 5, grad: 4 };
function cleanLook(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  Object.keys(LOOK_MAX).forEach(function (k) {
    const v = Number(raw[k]);
    out[k] = Number.isFinite(v) ? Math.max(0, Math.min(LOOK_MAX[k], Math.round(v))) : 0;
  });
  return out;
}

/* 校验收到的钱包：只有金币、已购清单、上次日期三个字段 */
const ITEM_RE = /^(outfit|acc|hair|hairColor|pattern|shoe|grad):\d{1,2}$/;
function safeWallet(raw) {
  let w = raw;
  if (typeof raw === 'string') {
    try { w = JSON.parse(raw); } catch (e) { w = null; }
  }
  if (!w || typeof w !== 'object') return null;
  const coins = Math.max(0, Math.min(999999, Number(w.coins) | 0));
  const owned = Array.isArray(w.owned)
    ? w.owned.filter(function (k) { return typeof k === 'string' && ITEM_RE.test(k); }).slice(0, 400)
    : [];
  const lastClaim = (typeof w.lastClaim === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(w.lastClaim)) ? w.lastClaim : '';
  return { coins: coins, owned: owned, lastClaim: lastClaim };
}

const EMPTY_WALLET = { coins: 0, owned: [], lastClaim: '' };
function walletOf(user) {
  return safeWallet(user && user.wallet) || Object.assign({}, EMPTY_WALLET, { owned: [] });
}

function tokenOf(req, body) {
  const h = req.headers['authorization'] || '';
  if (h.toLowerCase().indexOf('bearer ') === 0) return h.slice(7).trim();
  return body && body.token ? String(body.token) : '';
}

function presenceOf(id) { return presence.get(Number(id)) || null; }

/* 管理后台看的一行用户数据 */
function adminUser(u) {
  const w = walletOf(u);
  const p = presenceOf(u.id);
  return {
    id: String(u.id),
    name: u.name,
    coins: w.coins,
    owned: w.owned,
    look: safeLook(u.look),
    created: u.created,
    seen: u.seen || 0,
    banned: !!u.banned,
    note: u.note || '',
    online: !!(p && Date.now() - p.seen <= ONLINE_WINDOW),
    x: p ? p.x : null,
    y: p ? p.y : null
  };
}

function pushCmd(id, cmd) {
  const key = Number(id);
  const list = cmds.get(key) || [];
  list.push(cmd);
  if (list.length > 20) list.splice(0, list.length - 20);
  cmds.set(key, list);
}

/* ---------------- 定时清理 ---------------- */
setInterval(function () {
  const now = Date.now();
  presence.forEach(function (p, id) {
    if (now - p.seen > ONLINE_WINDOW * 2) presence.delete(id);
  });
}, 5000).unref();

/* ---------------- 接口 ---------------- */
async function handleApi(req, res, url) {
  const route = url.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Max-Age': '86400'
    });
    return res.end();
  }

  if (route === '/api/health') {
    return send(res, 200, { ok: true, storage: store.kind, users: store.count(), online: presence.size });
  }

  if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' });

  let body;
  try { body = await readJson(req); }
  catch (e) { return send(res, 400, { error: e.message }); }

  /* 注册 */
  if (route === '/api/register') {
    const name = cleanName(body.name);
    if (!name) return send(res, 400, { error: 'bad_name' });
    if (!validPass(body.pass)) return send(res, 400, { error: 'bad_pass' });
    const lower = name.toLowerCase();
    if (store.byName(lower)) return send(res, 409, { error: 'name_taken' });

    const salt = newSalt();
    const token = newToken();
    const look = cleanLook(body.look) || safeLook(null);
    let user;
    try {
      user = store.create({
        name: name, nameLower: lower, salt: salt, hash: hashPass(body.pass, salt),
        look: JSON.stringify(look), token: token, created: Date.now(), seen: Date.now()
      });
    } catch (e) {
      return send(res, 409, { error: 'name_taken' });
    }
    return send(res, 200, { token: token, user: { id: String(user.id), name: user.name, look: safeLook(user.look), wallet: safeWallet(user.wallet) } });
  }

  /* 登录 */
  if (route === '/api/login') {
    const name = cleanName(body.name);
    if (!name) return send(res, 400, { error: 'bad_name' });
    const user = store.byName(name.toLowerCase());
    if (!user) return send(res, 404, { error: 'no_user' });
    if (user.banned) return send(res, 403, { error: 'banned' });
    if (hashPass(body.pass, user.salt) !== user.hash) return send(res, 401, { error: 'bad_pass' });
    const token = newToken();
    store.setToken(user.id, token);
    store.touch(user.id, Date.now());
    return send(res, 200, { token: token, user: { id: String(user.id), name: user.name, look: safeLook(user.look), wallet: safeWallet(user.wallet) } });
  }

  /* 用 token 取回自己 */
  if (route === '/api/me') {
    const presented = tokenOf(req, body);
    const rv = revoked.get(presented);
    if (rv && Date.now() - rv.ts < 300000) return send(res, 403, { error: rv.reason });
    const user = store.byToken(presented);
    if (!user) return send(res, 401, { error: 'no_session' });
    if (user.banned) return send(res, 403, { error: 'banned' });
    return send(res, 200, { id: String(user.id), user: { id: String(user.id), name: user.name, look: safeLook(user.look), wallet: safeWallet(user.wallet) } });
  }

  /* 保存钱包（金币 / 已购 / 上次领奖） */
  if (route === '/api/wallet') {
    const user = store.byToken(tokenOf(req, body));
    if (!user) return send(res, 401, { error: 'no_session' });
    const w = safeWallet(body.wallet);
    if (!w) return send(res, 400, { error: 'bad_wallet' });
    store.setWallet(user.id, JSON.stringify(w));
    return send(res, 200, { ok: true, wallet: w });
  }

  /* 改形象 */
  if (route === '/api/look') {
    const user = store.byToken(tokenOf(req, body));
    if (!user) return send(res, 401, { error: 'no_session' });
    const look = cleanLook(body.look);
    if (!look) return send(res, 400, { error: 'bad_look' });
    store.setLook(user.id, JSON.stringify(look));
    return send(res, 200, { ok: true });
  }

  /* 发消息 */
  if (route === '/api/chat') {
    const user = store.byToken(tokenOf(req, body));
    if (!user) return send(res, 401, { error: 'no_session' });
    const text = String(body.text == null ? '' : body.text).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 60);
    if (!text) return send(res, 400, { error: 'empty' });
    const msg = store.addChat(user, text, Date.now());
    return send(res, 200, { message: msg });
  }

  /* 同步：上报自己位置，取回别人位置和新消息 */
  if (route === '/api/sync') {
    const presented = tokenOf(req, body);
    const rv = revoked.get(presented);
    if (rv && Date.now() - rv.ts < 300000) return send(res, 403, { error: rv.reason });

    const user = store.byToken(presented);
    if (!user) return send(res, 401, { error: 'no_session' });
    if (user.banned) {
      revoked.set(presented, { reason: 'banned', ts: Date.now() });
      store.dropToken(user.id);
      return send(res, 403, { error: 'banned' });
    }

    const now = Date.now();
    const x = Number(body.x), y = Number(body.y);
    const hasPos = Number.isFinite(x) && Number.isFinite(y);
    const prev = presenceOf(user.id) || { x: null, y: null, vx: 0, facing: 1, g: true };

    presence.set(user.id, {
      x: hasPos ? Math.round(x) : prev.x,
      y: hasPos ? Math.round(y) : prev.y,
      vx: Number.isFinite(Number(body.vx)) ? Math.round(Number(body.vx)) : prev.vx,
      facing: Number(body.facing) === -1 ? -1 : 1,
      g: body.g !== false,
      seen: now
    });
    if (now - (user.seen || 0) > 5000) store.touch(user.id, now);

    const cutoff = now - ONLINE_WINDOW;
    const users = [];
    presence.forEach(function (p, id) {
      if (p.seen < cutoff || id === user.id) return;
      const u = store.byId(id);
      if (!u) return;
      users.push({
        id: String(id),
        name: u.name,
        look: safeLook(u.look),
        x: p.x, y: p.y, vx: p.vx, facing: p.facing, g: p.g
      });
    });

    const chats = store.chatsSince(Number(body.since) || 0);

    /* 后台下发的指令：一次只给一条，客户端处理完下次再来取 */
    const queued = cmds.get(user.id);
    const cmd = queued && queued.length ? queued.shift() : null;

    /* 全服公告：客户端记着上次看到的 id，只推新的 */
    const ann = (announcement.id > (Number(body.annSeen) || 0) && announcement.text)
      ? { id: announcement.id, text: announcement.text }
      : null;

    return send(res, 200, {
      users: users,
      chats: chats,
      me: {
        id: String(user.id), name: user.name, look: safeLook(user.look),
        wallet: walletOf(user), banned: !!user.banned
      },
      cmd: cmd,
      ann: ann,
      online: users.length + 1
    });
  }

  /* ================= 管理后台 ================= */
  if (route === '/api/admin/login') {
    const key = String(body.key == null ? '' : body.key);
    if (key !== ADMIN_KEY) {
      console.log('[admin] 密钥错误');
      return send(res, 401, { error: 'bad_key' });
    }
    adminSeq++;
    const token = crypto.randomBytes(18).toString('hex');
    const label = 'admin#' + adminSeq;
    adminSessions.set(token, { ts: Date.now(), label: label });
    store.log(label, 'login', '', '管理后台登录');
    return send(res, 200, { token: token, label: label, storage: store.kind });
  }

  if (route.indexOf('/api/admin/') === 0) {
    const session = adminOf(body);
    if (!session) return send(res, 401, { error: 'no_admin' });

    /* 概览 */
    if (route === '/api/admin/overview') {
      const allUser = store.list(500);
      const now = Date.now();
      let coins = 0, ownedCount = 0, todayNew = 0, banned = 0;
      allUser.forEach(function (u) {
        const w = walletOf(u);
        coins += w.coins;
        ownedCount += w.owned.length;
        if (u.banned) banned++;
        if (now - (u.created || 0) < 86400000) todayNew++;
      });
      return send(res, 200, {
        users: store.count(),
        online: presence.size,
        todayNew: todayNew,
        coins: coins,
        ownedCount: ownedCount,
        banned: banned,
        storage: store.kind,
        adminLabel: session.label,
        announcement: announcement.text
      });
    }

    /* 在线实时状态 */
    if (route === '/api/admin/live') {
      const cutoff = Date.now() - ONLINE_WINDOW;
      const out = [];
      presence.forEach(function (p, id) {
        if (p.seen < cutoff) return;
        const u = store.byId(id);
        if (!u) return;
        const row = adminUser(u);
        row.x = p.x; row.y = p.y; row.facing = p.facing;
        out.push(row);
      });
      return send(res, 200, { players: out, now: Date.now() });
    }

    /* 用户列表 / 搜索 */
    if (route === '/api/admin/users') {
      const kw = String(body.q == null ? '' : body.q).trim().slice(0, 20);
      const list = store.list(Number(body.limit) || 200, kw);
      return send(res, 200, { users: list.map(adminUser) });
    }

    /* 单个用户详情 */
    if (route === '/api/admin/user') {
      const u = store.byId(body.id);
      if (!u) return send(res, 404, { error: 'no_user' });
      return send(res, 200, { user: adminUser(u), wallet: walletOf(u) });
    }

    /* 加/扣金币、发物品 */
    if (route === '/api/admin/grant') {
      const u = store.byId(body.id);
      if (!u) return send(res, 404, { error: 'no_user' });
      const w = walletOf(u);
      const delta = Math.round(Number(body.coins) || 0);
      const items = Array.isArray(body.items)
        ? body.items.filter(function (k) { return typeof k === 'string' && ITEM_RE.test(k); })
        : [];
      const before = w.coins;
      w.coins = Math.max(0, Math.min(999999, w.coins + delta));
      items.forEach(function (k) { if (w.owned.indexOf(k) === -1) w.owned.push(k); });
      if (w.owned.length > 400) w.owned = w.owned.slice(-400);
      store.setWallet(u.id, JSON.stringify(w));
      const bit = [];
      if (delta) bit.push((delta > 0 ? '+' : '') + delta + ' 金币');
      if (items.length) bit.push('物品 ' + items.join(', '));
      audit(session, 'grant', u.name, bit.join(' / ') + '（' + before + ' → ' + w.coins + '）');
      return send(res, 200, { ok: true, user: adminUser(store.byId(u.id)) });
    }

    /* 改密码 */
    if (route === '/api/admin/setpass') {
      const u = store.byId(body.id);
      if (!u) return send(res, 404, { error: 'no_user' });
      if (!validPass(body.pass)) return send(res, 400, { error: 'bad_pass' });
      const salt = newSalt();
      store.setPass(u.id, salt, hashPass(body.pass, salt));
      store.dropToken(u.id);            /* 旧会话作废，逼他用新密码重登 */
      audit(session, 'setpass', u.name, '重置密码');
      return send(res, 200, { ok: true });
    }

    /* 封禁 / 解封 */
    if (route === '/api/admin/ban') {
      const u = store.byId(body.id);
      if (!u) return send(res, 404, { error: 'no_user' });
      const banned = !!body.banned;
      if (banned && u.token) revoked.set(u.token, { reason: 'banned', ts: Date.now() });
      store.setBanned(u.id, banned);
      presence.delete(u.id);
      audit(session, banned ? 'ban' : 'unban', u.name, String(body.reason || '').slice(0, 80));
      return send(res, 200, { ok: true, user: adminUser(store.byId(u.id)) });
    }

    /* 踢下线（不封号，断了会话即可） */
    if (route === '/api/admin/kick') {
      const u = store.byId(body.id);
      if (!u) return send(res, 404, { error: 'no_user' });
      if (u.token) revoked.set(u.token, { reason: 'kicked', ts: Date.now() });
      store.dropToken(u.id);
      presence.delete(u.id);
      audit(session, 'kick', u.name, '踢下线');
      return send(res, 200, { ok: true });
    }

    /* 备注 */
    if (route === '/api/admin/note') {
      const u = store.byId(body.id);
      if (!u) return send(res, 404, { error: 'no_user' });
      store.setNote(u.id, String(body.note || '').slice(0, 100));
      audit(session, 'note', u.name, String(body.note || '').slice(0, 100));
      return send(res, 200, { ok: true });
    }

    /* 直接改形象 */
    if (route === '/api/admin/look') {
      const u = store.byId(body.id);
      if (!u) return send(res, 404, { error: 'no_user' });
      const look = cleanLook(body.look);
      if (!look) return send(res, 400, { error: 'bad_look' });
      store.setLook(u.id, JSON.stringify(look));
      audit(session, 'look', u.name, JSON.stringify(look));
      return send(res, 200, { ok: true });
    }

    /* 删号 */
    if (route === '/api/admin/delete') {
      const u = store.byId(body.id);
      if (!u) return send(res, 404, { error: 'no_user' });
      presence.delete(u.id);
      store.del(u.id);
      audit(session, 'delete', u.name, '删除账号');
      return send(res, 200, { ok: true });
    }

    /* 下发指令：传送 / 头顶提示 / 强制换装 */
    if (route === '/api/admin/cmd') {
      const u = store.byId(body.id);
      if (!u) return send(res, 404, { error: 'no_user' });
      const kind = String(body.kind || '');
      let cmd = null;
      if (kind === 'warp') {
        cmd = { type: 'warp' };
        if (body.dx != null || body.dy != null) {
          cmd.dx = Math.round(Number(body.dx) || 0);
          cmd.dy = Math.round(Number(body.dy) || 0);
        } else {
          cmd.x = Math.round(Number(body.x) || 0);
          cmd.y = Math.round(Number(body.y) || 0);
        }
      } else if (kind === 'say') {
        const text = String(body.text || '').slice(0, 40);
        if (!text) return send(res, 400, { error: 'empty' });
        cmd = { type: 'say', text: text };
      } else if (kind === 'look') {
        cmd = { type: 'look', look: cleanLook(body.look) };
      } else {
        return send(res, 400, { error: 'bad_kind' });
      }
      pushCmd(u.id, cmd);
      audit(session, 'cmd', u.name, kind);
      return send(res, 200, { ok: true });
    }

    /* 全服广播 */
    if (route === '/api/admin/broadcast') {
      const text = String(body.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 60);
      if (!text) return send(res, 400, { error: 'empty' });
      announcement = { id: announcement.id + 1, text: text, ts: Date.now() };
      audit(session, 'broadcast', '', text);
      return send(res, 200, { ok: true, id: announcement.id });
    }

    /* 操作日志 */
    if (route === '/api/admin/logs') {
      return send(res, 200, { logs: store.logs(Number(body.limit) || 60) });
    }

    return send(res, 404, { error: 'not_found' });
  }

  return send(res, 404, { error: 'not_found' });
}

function safeLook(raw) {
  const blank = { skin: 0, hair: 0, hairColor: 0, outfit: 0, acc: 0, pattern: 0, shoe: 0, grad: 0 };
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return cleanLook(v) || blank;
  } catch (e) {
    return blank;
  }
}

/* ---------------- 静态文件 ---------------- */
function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.join(ROOT, rel);
  const resolved = path.resolve(file);

  if (resolved.indexOf(path.resolve(ROOT) + path.sep) !== 0 && resolved !== path.resolve(ROOT)) {
    res.writeHead(403); return res.end('forbidden');
  }
  if (rel.indexOf('/server/') === 0 || rel.indexOf('/.git') === 0) {
    res.writeHead(404); return res.end('not found');
  }

  fs.stat(resolved, function (err, st) {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('not found');
    }
    const ext = path.extname(resolved).toLowerCase();
    const isHtml = ext === '.html';
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=300'
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

const server = http.createServer(function (req, res) {
  let url;
  try { url = new URL(req.url, 'http://localhost'); }
  catch (e) { res.writeHead(400); return res.end('bad request'); }

  if (url.pathname.indexOf('/api/') === 0) {
    handleApi(req, res, url).catch(function (e) {
      console.error('[api]', e && e.message);
      try { send(res, 500, { error: 'server_error' }); } catch (e2) { /* ignore */ }
    });
    return;
  }
  serveStatic(req, res, url);
});

server.listen(PORT, HOST, function () {
  console.log('[6767 小广场] listening on http://' + HOST + ':' + PORT + '  storage=' + store.kind + '  users=' + store.count());
});
