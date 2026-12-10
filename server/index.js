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

/* 校验收到的 look，只允许已知字段，避免客户端塞任意对象 */
const LOOK_KEYS = ['skin', 'hair', 'hairColor', 'outfit', 'acc'];
function cleanLook(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (let i = 0; i < LOOK_KEYS.length; i++) {
    const k = LOOK_KEYS[i];
    const v = Number(raw[k]);
    out[k] = Number.isFinite(v) ? Math.max(0, Math.min(15, Math.round(v))) : 0;
  }
  return out;
}

/* 校验收到的钱包：只有金币、已购清单、上次日期三个字段 */
function safeWallet(raw) {
  let w = raw;
  if (typeof raw === 'string') {
    try { w = JSON.parse(raw); } catch (e) { w = null; }
  }
  if (!w || typeof w !== 'object') return null;
  const coins = Math.max(0, Math.min(999999, Number(w.coins) | 0));
  const owned = Array.isArray(w.owned)
    ? w.owned.filter(function (k) { return typeof k === 'string' && /^(outfit|acc):\d{1,2}$/.test(k); }).slice(0, 200)
    : [];
  const lastClaim = (typeof w.lastClaim === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(w.lastClaim)) ? w.lastClaim : '';
  return { coins: coins, owned: owned, lastClaim: lastClaim };
}

function tokenOf(req, body) {
  const h = req.headers['authorization'] || '';
  if (h.toLowerCase().indexOf('bearer ') === 0) return h.slice(7).trim();
  return body && body.token ? String(body.token) : '';
}

function presenceOf(id) { return presence.get(Number(id)) || null; }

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
    const look = cleanLook(body.look) || { skin: 0, hair: 0, hairColor: 0, outfit: 0, acc: 0 };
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
    if (hashPass(body.pass, user.salt) !== user.hash) return send(res, 401, { error: 'bad_pass' });
    const token = newToken();
    store.setToken(user.id, token);
    store.touch(user.id, Date.now());
    return send(res, 200, { token: token, user: { id: String(user.id), name: user.name, look: safeLook(user.look), wallet: safeWallet(user.wallet) } });
  }

  /* 用 token 取回自己 */
  if (route === '/api/me') {
    const user = store.byToken(tokenOf(req, body));
    if (!user) return send(res, 401, { error: 'no_session' });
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
    const user = store.byToken(tokenOf(req, body));
    if (!user) return send(res, 401, { error: 'no_session' });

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
    return send(res, 200, {
      users: users,
      chats: chats,
      me: { id: String(user.id), name: user.name, look: safeLook(user.look) },
      online: users.length + 1
    });
  }

  return send(res, 404, { error: 'not_found' });
}

function safeLook(raw) {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return cleanLook(v) || { skin: 0, hair: 0, hairColor: 0, outfit: 0, acc: 0 };
  } catch (e) {
    return { skin: 0, hair: 0, hairColor: 0, outfit: 0, acc: 0 };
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
