/* =========================================================
   api.js —— 账号层（两种存储，自动选）

   1) 服务器模式：有后端（同源 /api 或 config.js 里指了地址）时，
      账号存在服务器数据库里。
   2) 本机模式：没有后端时（例如 GitHub Pages 纯静态托管），
      账号存在浏览器 localStorage 里：昵称 + 密码（加盐哈希）+ 形象。
      下次输入同样的昵称密码就能回来，形象和记录都还在。

   对外接口完全一致，上层代码不用关心是哪一种。
   ========================================================= */
(function (global) {
  'use strict';

  const BASE = String(global.PLAZA_API || '').replace(/\/+$/, '');
  const K_TOKEN = 'sq6767.token';
  const K_USERS = 'sq6767.users';
  const K_LAST = 'sq6767.lastName';
  const K_OLD = 'sq6767.accounts';   /* 早期版本用的键，登录时自动迁移过来 */
  const K_MIG = 'sq6767.migrated';
  const K_ADMIN = 'sq6767.adminToken';
  const K_ADMIN_KEY = 'sq6767.adminKey';
  const K_ANN = 'sq6767.ann';
  const K_ALOG = 'sq6767.adminLog';
  const PASS_MIN = 4;

  let token = '';
  try { token = localStorage.getItem(K_TOKEN) || ''; } catch (e) { token = ''; }
  let adminToken = '';
  try { adminToken = localStorage.getItem(K_ADMIN) || ''; } catch (e) { adminToken = ''; }

  let readyP = null;

  function fail(code, msg) {
    const e = new Error(msg || code);
    e.code = code;
    return e;
  }

  function setToken(t) {
    token = t || '';
    try {
      if (token) localStorage.setItem(K_TOKEN, token);
      else localStorage.removeItem(K_TOKEN);
    } catch (e) { /* ignore */ }
  }

  /* ---------------- 服务器模式 ---------------- */
  async function post(path, body, timeout) {
    let res;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeout || 8000) : null;
    try {
      res = await fetch(BASE + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
        signal: ctl ? ctl.signal : undefined
      });
    } catch (e) {
      if (timer) clearTimeout(timer);
      throw fail('offline', '连不上服务器');
    }
    if (timer) clearTimeout(timer);
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      throw Object.assign(fail((data && data.error) || ('http_' + res.status)), { status: res.status });
    }
    return data || {};
  }

  /* ---------------- 本机模式 ---------------- */
  function readUsers() {
    try {
      const o = JSON.parse(localStorage.getItem(K_USERS) || '{}');
      return o && typeof o === 'object' ? o : {};
    } catch (e) { return {}; }
  }
  function writeUsers(o) {
    try { localStorage.setItem(K_USERS, JSON.stringify(o)); }
    catch (e) { throw fail('quota', '浏览器存储写不进去了'); }
  }
  function parseWallet(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function pub(u) { return { id: u.id, name: u.name, look: u.look || null, wallet: parseWallet(u.wallet) }; }
  function newId() { return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function newSalt() { return Math.random().toString(36).slice(2, 10); }

  async function hashPass(pass, salt) {
    const str = 'sq6767|' + salt + '|' + pass;
    try {
      if (global.crypto && crypto.subtle && crypto.subtle.digest) {
        const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
        return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (e) { /* http 或老浏览器 -> 降级 */ }
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
    }
    return 'f' + h.toString(16).padStart(8, '0');
  }

  /* 旧版算法：sha256('sq6767|' + 密码) 取前 40 位 */
  async function legacyHash(pass) {
    try {
      if (global.crypto && crypto.subtle && crypto.subtle.digest) {
        const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('sq6767|' + pass));
        return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
      }
    } catch (e) {}
    return '';
  }

  /* 把早期版本的 sq6767.accounts 迁到新结构，老账号照样能登 */
  function migrateOld() {
    try {
      if (localStorage.getItem(K_MIG)) return;
      const raw = localStorage.getItem(K_OLD);
      if (raw) {
        const old = JSON.parse(raw) || {};
        const users = readUsers();
        let changed = false;
        Object.keys(old).forEach(function (nm) {
          const key = nm.toLowerCase();
          if (users[key]) return;
          const o = old[nm] || {};
          users[key] = {
            id: newId(), name: o.name || nm, salt: '', hash: '',
            legacy: o.hash || '', look: o.look || null,
            created: o.created || Date.now()
          };
          changed = true;
        });
        if (changed) writeUsers(users);
      }
      localStorage.setItem(K_MIG, '1');
    } catch (e) { /* ignore */ }
  }

  function userByToken(t) {
    if (!t || t.indexOf('local.') !== 0) return null;
    const id = t.split('.')[1];
    const users = readUsers();
    for (const k in users) if (users[k] && users[k].id === id) return { key: k, user: users[k] };
    return null;
  }

  async function localRegister(name, pass, look) {
    const key = name.toLowerCase();
    const users = readUsers();
    if (users[key]) throw fail('name_taken', '这个名字已经有人用了');
    if (!pass || pass.length < PASS_MIN) throw fail('bad_pass', '密码太短');
    const salt = newSalt();
    const u = {
      id: newId(), name: name, salt: salt,
      hash: await hashPass(pass, salt),
      look: look || null, created: Date.now(), seen: Date.now()
    };
    users[key] = u;
    writeUsers(users);
    try { localStorage.setItem(K_LAST, name); } catch (e) {}
    return { token: 'local.' + u.id + '.' + Date.now().toString(36), user: pub(u) };
  }

  async function localLogin(name, pass) {
    const key = name.toLowerCase();
    const users = readUsers();
    const u = users[key];
    if (!u) throw fail('no_user', '没这个账号');
    if (u.banned) throw fail('banned', '这个账号被封禁了');

    let ok = false;
    if (u.legacy) {
      ok = (await legacyHash(pass)) === u.legacy;
      if (ok) {                       /* 老账号登录成功就顺手升级成新格式 */
        u.salt = newSalt();
        u.hash = await hashPass(pass, u.salt);
        delete u.legacy;
      }
    } else {
      ok = (await hashPass(pass, u.salt || '')) === u.hash;
    }
    if (!ok) throw fail('bad_pass', '密码不对');

    u.seen = Date.now();
    u.kickAt = 0;
    writeUsers(users);
    try { localStorage.setItem(K_LAST, u.name); } catch (e) {}
    return { token: 'local.' + u.id + '.' + Date.now().toString(36), user: pub(u) };
  }

  function localMe() {
    const hit = userByToken(token);
    if (!hit) throw fail('no_session', '登录状态失效');
    if (hit.user.banned) throw fail('banned', '这个账号被封禁了');
    if (hit.user.kickAt && Date.now() - hit.user.kickAt < 60000) throw fail('kicked', '被管理员请下线了');
    return { id: hit.user.id, user: pub(hit.user) };
  }

  function localSaveWallet(w) {
    const hit = userByToken(token);
    if (!hit) throw fail('no_session', '登录状态失效');
    const users = readUsers();
    if (!users[hit.key]) throw fail('no_session', '登录状态失效');
    users[hit.key].wallet = w;
    writeUsers(users);
    return { ok: true, wallet: w };
  }

  function localSaveLook(look) {
    const hit = userByToken(token);
    if (!hit) throw fail('no_session', '登录状态失效');
    const users = readUsers();
    if (!users[hit.key]) throw fail('no_session', '登录状态失效');
    users[hit.key].look = look;
    writeUsers(users);
    return { ok: true, user: pub(users[hit.key]) };
  }

  /* ---------------- 本机模式的管理后台 ----------------
     没有后端时，后台只能管这台浏览器里的账号（同一台设备上的多个标签页）。
     跨设备管人必须起 server/index.js。 */
  function localAdminKey() {
    let k = '';
    try { k = localStorage.getItem(K_ADMIN_KEY) || ''; } catch (e) { k = ''; }
    if (!k) {
      k = '6767';
      try { localStorage.setItem(K_ADMIN_KEY, k); } catch (e) {}
    }
    return k;
  }

  function readLog() {
    try {
      const a = JSON.parse(localStorage.getItem(K_ALOG) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function pushLog(actor, action, target, detail) {
    const arr = readLog();
    arr.unshift({ id: arr.length + 1, actor: actor, action: action, target: target || '', detail: detail || '', ts: Date.now() });
    try { localStorage.setItem(K_ALOG, JSON.stringify(arr.slice(0, 200))); } catch (e) {}
  }

  function walletOfUser(u) {
    const w = parseWallet(u && u.wallet) || {};
    return {
      coins: Math.max(0, Math.min(999999, Number(w.coins) | 0)),
      owned: Array.isArray(w.owned) ? w.owned.slice(0, 400) : [],
      lastClaim: typeof w.lastClaim === 'string' ? w.lastClaim : ''
    };
  }

  function localAdminUser(u) {
    if (!u) return null;
    const w = walletOfUser(u);
    return {
      id: u.id, name: u.name, coins: w.coins, owned: w.owned, look: u.look || null,
      created: u.created || 0, seen: u.seen || 0,
      banned: !!u.banned, note: u.note || '', online: false,
      kicked: !!(u.kickAt && Date.now() - u.kickAt < 60000)
    };
  }

  function findLocal(id) {
    const users = readUsers();
    for (const k in users) if (users[k] && users[k].id === id) return { key: k, user: users[k], users: users };
    return null;
  }

  const localAdmin = {
    kind: 'local',

    workers() { return 1; },

    async login(key) {
      if (String(key) !== localAdminKey()) { const e = fail('bad_key', '密钥不对'); throw e; }
      return { token: 'local', label: '本机管理员', storage: 'local', hint: localAdminKey() };
    },

    async overview() {
      const users = readUsers();
      const list = Object.keys(users).map(function (k) { return users[k]; });
      let coins = 0, owned = 0, banned = 0, todayNew = 0;
      const now = Date.now();
      list.forEach(function (u) {
        const w = walletOfUser(u);
        coins += w.coins; owned += w.owned.length;
        if (u.banned) banned++;
        if (now - (u.created || 0) < 86400000) todayNew++;
      });
      return {
        users: list.length, online: 0, todayNew: todayNew, coins: coins,
        ownedCount: owned, banned: banned, storage: 'local', adminLabel: '本机管理员',
        announcement: (function () { try { return (JSON.parse(localStorage.getItem(K_ANN) || 'null') || {}).text || ''; } catch (e) { return ''; } })()
      };
    },

    async live() { return { players: [], now: Date.now() }; },

    async users(q) {
      const users = readUsers();
      let list = Object.keys(users).map(function (k) { return users[k]; });
      if (q) {
        const s = String(q).toLowerCase();
        list = list.filter(function (u) { return String(u.name || '').toLowerCase().indexOf(s) !== -1; });
      }
      list.sort(function (a, b) { return (b.seen || 0) - (a.seen || 0); });
      return { users: list.slice(0, 200).map(localAdminUser) };
    },

    async user(id) {
      const hit = findLocal(id);
      if (!hit) throw fail('no_user', '没这个账号');
      return { user: localAdminUser(hit.user), wallet: walletOfUser(hit.user) };
    },

    async grant(id, coins, items) {
      const hit = findLocal(id);
      if (!hit) throw fail('no_user', '没这个账号');
      const w = walletOfUser(hit.user);
      const delta = Math.round(Number(coins) || 0);
      w.coins = Math.max(0, Math.min(999999, w.coins + delta));
      (items || []).forEach(function (k) { if (w.owned.indexOf(k) === -1) w.owned.push(k); });
      hit.user.wallet = w;
      writeUsers(hit.users);
      const bit = [];
      if (delta) bit.push((delta > 0 ? '+' : '') + delta + ' 金币');
      if (items && items.length) bit.push('物品 ' + items.join(', '));
      pushLog('本机管理员', 'grant', hit.user.name, bit.join(' / '));
      return { ok: true, user: localAdminUser(hit.user) };
    },

    async setpass(id, pass) {
      if (!pass || String(pass).length < PASS_MIN) throw fail('bad_pass', '密码太短');
      const hit = findLocal(id);
      if (!hit) throw fail('no_user', '没这个账号');
      hit.user.salt = newSalt();
      hit.user.hash = await hashPass(String(pass), hit.user.salt);
      delete hit.user.legacy;
      writeUsers(hit.users);
      pushLog('本机管理员', 'setpass', hit.user.name, '重置密码');
      return { ok: true };
    },

    async ban(id, banned) {
      const hit = findLocal(id);
      if (!hit) throw fail('no_user', '没这个账号');
      hit.user.banned = !!banned;
      if (banned) hit.user.kickAt = Date.now();
      writeUsers(hit.users);
      pushLog('本机管理员', banned ? 'ban' : 'unban', hit.user.name, '');
      return { ok: true, user: localAdminUser(hit.user) };
    },

    async kick(id) {
      const hit = findLocal(id);
      if (!hit) throw fail('no_user', '没这个账号');
      hit.user.kickAt = Date.now();
      writeUsers(hit.users);
      pushLog('本机管理员', 'kick', hit.user.name, '踢下线');
      return { ok: true };
    },

    async note(id, note) {
      const hit = findLocal(id);
      if (!hit) throw fail('no_user', '没这个账号');
      hit.user.note = String(note || '').slice(0, 100);
      writeUsers(hit.users);
      return { ok: true };
    },

    async look(id, look) {
      const hit = findLocal(id);
      if (!hit) throw fail('no_user', '没这个账号');
      hit.user.look = look;
      writeUsers(hit.users);
      pushLog('本机管理员', 'look', hit.user.name, JSON.stringify(look));
      return { ok: true };
    },

    async del(id) {
      const hit = findLocal(id);
      if (!hit) throw fail('no_user', '没这个账号');
      delete hit.users[hit.key];
      writeUsers(hit.users);
      pushLog('本机管理员', 'delete', hit.user.name, '删除账号');
      return { ok: true };
    },

    /* 本机没有服务端，广播写进 localStorage，net.js 会轮询到 */
    async broadcast(text) {
      const cur = (function () { try { return JSON.parse(localStorage.getItem(K_ANN) || 'null') || {}; } catch (e) { return {}; } })();
      const msg = { id: (Number(cur.id) || 0) + 1, text: String(text || '').slice(0, 60), ts: Date.now() };
      try { localStorage.setItem(K_ANN, JSON.stringify(msg)); } catch (e) {}
      pushLog('本机管理员', 'broadcast', '', msg.text);
      return { ok: true, id: msg.id };
    },

    /* 指令走 BroadcastChannel，游戏页的 net.js 会接 */
    async cmd(id, kind, payload) {
      const hit = findLocal(id);
      if (!hit) throw fail('no_user', '没这个账号');
      const msg = { type: kind, name: hit.user.name };
      if (payload) Object.assign(msg, payload);
      if (typeof BroadcastChannel === 'function') {
        try {
          const ch = new BroadcastChannel('sq6767.plaza');
          ch.postMessage({ t: 'ctl', cmd: msg, from: 'admin' });
          ch.close();
        } catch (e) {}
      }
      pushLog('本机管理员', 'cmd', hit.user.name, kind);
      return { ok: true };
    },

    async logs(limit) { return { logs: readLog().slice(0, limit || 60) }; }
  };

  /* 服务器模式的管理调用：统一带 adminToken，掉线自动失效 */
  async function adminPost(path, body) {
    if (API.mode !== 'server') throw fail('no_server', '本机模式没有这个接口');
    try {
      return await post(path, Object.assign({ adminToken: adminToken }, body || {}));
    } catch (e) {
      if (e.code === 'no_admin') API.admin.clear();
      throw e;
    }
  }

  /* ---------------- 探测：有没有后端 ---------------- */
  function detect() {
    if (readyP) return readyP;
    readyP = (async function () {
      migrateOld();
      try {
        const d = await post('/api/health', {}, 1600);
        if (d && (d.ok || d.storage || d.users != null)) {
          API.mode = 'server';
          return 'server';
        }
      } catch (e) { /* 404 / 501 / 断网 / file:// 都当没有后端 */ }
      /* 配了远端地址却连不上：记一笔，界面上要说清楚，别让人以为「明明配了却没生效」 */
      if (BASE) API.remoteDown = true;
      API.mode = 'local';
      return 'local';
    })();
    return readyP;
  }

  /* ---------------- 对外 ---------------- */
  const API = {
    base: BASE,
    mode: 'unknown',
    remoteDown: false,        /* 配了远端地址但连不上 */
    passMin: PASS_MIN,

    ready: detect,
    token() { return token; },
    hasToken() { return !!token; },
    setToken: setToken,
    clearToken() { setToken(''); },
    lastName() {
      try { return localStorage.getItem(K_LAST) || ''; } catch (e) { return ''; }
    },

    async register(name, pass, look) {
      await API.ready();
      if (API.mode === 'server') return post('/api/register', { name: name, pass: pass, look: look });
      return localRegister(name, pass, look);
    },

    async login(name, pass) {
      await API.ready();
      if (API.mode === 'server') return post('/api/login', { name: name, pass: pass });
      return localLogin(name, pass);
    },

    async me() {
      await API.ready();
      if (API.mode === 'server') return post('/api/me', { token: token });
      return localMe();
    },

    async saveWallet(w) {
      await API.ready();
      if (API.mode === 'server') return post('/api/wallet', { token: token, wallet: w });
      return localSaveWallet(w);
    },

    async saveLook(look) {
      await API.ready();
      if (API.mode === 'server') return post('/api/look', { token: token, look: look });
      return localSaveLook(look);
    },

    async chat(text) {
      await API.ready();
      if (API.mode === 'server') return post('/api/chat', { token: token, text: text });
      return { ok: true };
    },

    async sync(payload) {
      await API.ready();
      if (API.mode === 'server') return post('/api/sync', Object.assign({ token: token }, payload));
      return { ok: true };
    },

    health() { return post('/api/health', {}); },

    /* ---------------- 管理后台 ---------------- */
    admin: {
      token() { return adminToken; },
      hasToken() { return !!adminToken; },
      clear() {
        adminToken = '';
        try { localStorage.removeItem(K_ADMIN); } catch (e) {}
      },
      /* 本机模式下的默认密钥，后台页面要提示给用户 */
      localKey() { return localAdminKey(); },

      async login(key) {
        await API.ready();
        let r;
        if (API.mode === 'server') r = await post('/api/admin/login', { key: key });
        else r = await localAdmin.login(key);
        adminToken = r.token || 'local';
        try { localStorage.setItem(K_ADMIN, adminToken); } catch (e) {}
        return r;
      },

      async overview() {
        await API.ready();
        return API.mode === 'server' ? adminPost('/api/admin/overview') : localAdmin.overview();
      },
      async live() {
        await API.ready();
        return API.mode === 'server' ? adminPost('/api/admin/live') : localAdmin.live();
      },
      async users(q, limit) {
        await API.ready();
        return API.mode === 'server' ? adminPost('/api/admin/users', { q: q, limit: limit }) : localAdmin.users(q, limit);
      },
      async user(id) {
        await API.ready();
        return API.mode === 'server' ? adminPost('/api/admin/user', { id: id }) : localAdmin.user(id);
      },
      async grant(id, coins, items) {
        await API.ready();
        return API.mode === 'server'
          ? adminPost('/api/admin/grant', { id: id, coins: coins, items: items })
          : localAdmin.grant(id, coins, items);
      },
      async setpass(id, pass) {
        await API.ready();
        return API.mode === 'server' ? adminPost('/api/admin/setpass', { id: id, pass: pass }) : localAdmin.setpass(id, pass);
      },
      async ban(id, banned, reason) {
        await API.ready();
        return API.mode === 'server'
          ? adminPost('/api/admin/ban', { id: id, banned: !!banned, reason: reason })
          : localAdmin.ban(id, !!banned);
      },
      async kick(id) {
        await API.ready();
        return API.mode === 'server' ? adminPost('/api/admin/kick', { id: id }) : localAdmin.kick(id);
      },
      async note(id, note) {
        await API.ready();
        return API.mode === 'server' ? adminPost('/api/admin/note', { id: id, note: note }) : localAdmin.note(id, note);
      },
      async look(id, look) {
        await API.ready();
        return API.mode === 'server' ? adminPost('/api/admin/look', { id: id, look: look }) : localAdmin.look(id, look);
      },
      async del(id) {
        await API.ready();
        return API.mode === 'server' ? adminPost('/api/admin/delete', { id: id }) : localAdmin.del(id);
      },
      async broadcast(text) {
        await API.ready();
        return API.mode === 'server'
          ? adminPost('/api/admin/broadcast', { text: text })
          : localAdmin.broadcast(text);
      },
      async cmd(id, kind, payload) {
        await API.ready();
        return API.mode === 'server'
          ? adminPost('/api/admin/cmd', Object.assign({ id: id, kind: kind }, payload || {}))
          : localAdmin.cmd(id, kind, payload);
      },
      async logs(limit) {
        await API.ready();
        return API.mode === 'server' ? adminPost('/api/admin/logs', { limit: limit }) : localAdmin.logs(limit);
      }
    },

    /* 本机模式下的账号清单（登录页做提示用） */
    localNames() {
      const users = readUsers();
      return Object.keys(users).map((k) => users[k].name);
    }
  };

  global.API = API;
})(window);
