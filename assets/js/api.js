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
  const PASS_MIN = 4;

  let token = '';
  try { token = localStorage.getItem(K_TOKEN) || ''; } catch (e) { token = ''; }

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
    writeUsers(users);
    try { localStorage.setItem(K_LAST, u.name); } catch (e) {}
    return { token: 'local.' + u.id + '.' + Date.now().toString(36), user: pub(u) };
  }

  function localMe() {
    const hit = userByToken(token);
    if (!hit) throw fail('no_session', '登录状态失效');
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
      API.mode = 'local';
      return 'local';
    })();
    return readyP;
  }

  /* ---------------- 对外 ---------------- */
  const API = {
    base: BASE,
    mode: 'unknown',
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

    /* 本机模式下的账号清单（登录页做提示用） */
    localNames() {
      const users = readUsers();
      return Object.keys(users).map((k) => users[k].name);
    }
  };

  global.API = API;
})(window);
