/* =========================================================
   store.js —— 真正的持久化：优先 SQLite（node:sqlite），
   运行环境不支持时降级为 JSON 文件，接口保持一致。
   ========================================================= */
'use strict';

const fs = require('fs');
const path = require('path');

/* 数据目录：默认 server/data；云主机上把 DATA_DIR 指到挂载卷，重启/重新部署才不丢号 */
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

function norm(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    name: row.name,
    nameLower: row.name_lower,
    salt: row.salt,
    hash: row.hash,
    look: row.look,
    wallet: row.wallet || null,
    token: row.token,
    banned: Number(row.banned) || 0,
    note: row.note || '',
    created: Number(row.created),
    seen: Number(row.seen) || 0
  };
}

/* ---------------- SQLite ---------------- */
function openSqlite() {
  let DatabaseSync;
  try {
    DatabaseSync = require('node:sqlite').DatabaseSync;
  } catch (e) {
    return null;
  }
  if (!DatabaseSync) return null;

  const file = path.join(DATA_DIR, 'plaza.db');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    name_lower TEXT NOT NULL UNIQUE,
    salt TEXT NOT NULL,
    hash TEXT NOT NULL,
    look TEXT NOT NULL,
    token TEXT UNIQUE,
    created INTEGER NOT NULL,
    seen INTEGER NOT NULL DEFAULT 0
  )`);
  /* 老库补一列：钱包（金币 / 已购 / 上次领奖日期） */
  try { db.exec('ALTER TABLE users ADD COLUMN wallet TEXT'); } catch (e) { /* 已经有了 */ }
  /* 管理员用的两列：封禁标记、备注 */
  try { db.exec('ALTER TABLE users ADD COLUMN banned INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* 已经有了 */ }
  try { db.exec('ALTER TABLE users ADD COLUMN note TEXT'); } catch (e) { /* 已经有了 */ }

  /* 操作日志：谁在什么时候动了谁 */
  db.exec(`CREATE TABLE IF NOT EXISTS admin_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT,
    detail TEXT,
    ts INTEGER NOT NULL
  )`);

  db.exec(`CREATE TABLE IF NOT EXISTS chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    text TEXT NOT NULL,
    ts INTEGER NOT NULL
  )`);

  const q = {
    byName: db.prepare('SELECT * FROM users WHERE name_lower = ?'),
    byToken: db.prepare('SELECT * FROM users WHERE token = ?'),
    byId: db.prepare('SELECT * FROM users WHERE id = ?'),
    ins: db.prepare('INSERT INTO users (name, name_lower, salt, hash, look, token, created, seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    setLook: db.prepare('UPDATE users SET look = ? WHERE id = ?'),
    setWallet: db.prepare('UPDATE users SET wallet = ? WHERE id = ?'),
    setToken: db.prepare('UPDATE users SET token = ? WHERE id = ?'),
    dropToken: db.prepare('UPDATE users SET token = NULL WHERE id = ?'),
    touch: db.prepare('UPDATE users SET seen = ? WHERE id = ?'),
    online: db.prepare('SELECT * FROM users WHERE seen >= ? ORDER BY seen DESC LIMIT 60'),
    insChat: db.prepare('INSERT INTO chats (user_id, name, text, ts) VALUES (?, ?, ?, ?)'),
    chats: db.prepare('SELECT * FROM chats WHERE id > ? ORDER BY id DESC LIMIT 40'),
    count: db.prepare('SELECT COUNT(*) AS c FROM users'),

    /* 管理后台 */
    list: db.prepare('SELECT * FROM users ORDER BY seen DESC LIMIT ?'),
    search: db.prepare("SELECT * FROM users WHERE name_lower LIKE ? ORDER BY seen DESC LIMIT ?"),
    setPass: db.prepare('UPDATE users SET salt = ?, hash = ? WHERE id = ?'),
    setBanned: db.prepare('UPDATE users SET banned = ?, token = NULL WHERE id = ?'),
    setNote: db.prepare('UPDATE users SET note = ? WHERE id = ?'),
    del: db.prepare('DELETE FROM users WHERE id = ?'),
    insLog: db.prepare('INSERT INTO admin_log (actor, action, target, detail, ts) VALUES (?, ?, ?, ?, ?)'),
    logs: db.prepare('SELECT * FROM admin_log ORDER BY id DESC LIMIT ?')
  };

  return {
    kind: 'sqlite',
    byName(l) { return norm(q.byName.get(String(l))); },
    byToken(t) { return t ? norm(q.byToken.get(String(t))) : null; },
    byId(id) { return norm(q.byId.get(Number(id))); },
    create(u) {
      const r = q.ins.run(u.name, u.nameLower, u.salt, u.hash, u.look, u.token, u.created, u.seen);
      return norm(q.byId.get(Number(r.lastInsertRowid)));
    },
    setLook(id, look) { q.setLook.run(look, Number(id)); },
    setWallet(id, wallet) { q.setWallet.run(wallet, Number(id)); },
    setToken(id, token) { q.setToken.run(token, Number(id)); },
    dropToken(id) { q.dropToken.run(Number(id)); },
    touch(id, ts) { q.touch.run(Number(ts), Number(id)); },
    online(since) { return q.online.all(Number(since)).map(norm); },
    addChat(u, text, ts) {
      const r = q.insChat.run(Number(u.id), u.name, text, Number(ts));
      return { id: Number(r.lastInsertRowid), name: u.name, text: text, ts: Number(ts) };
    },
    chatsSince(id) {
      return q.chats.all(Number(id)).map(function (r) {
        return { id: Number(r.id), name: r.name, text: r.text, ts: Number(r.ts) };
      }).reverse();
    },
    count() { return Number(q.count.get().c); },
    list(limit, keyword) {
      const lim = Math.max(1, Math.min(500, Number(limit) || 200));
      if (keyword) return q.search.all('%' + String(keyword).toLowerCase() + '%', lim).map(norm);
      return q.list.all(lim).map(norm);
    },
    setPass(id, salt, hash) { q.setPass.run(salt, hash, Number(id)); },
    setBanned(id, banned) { q.setBanned.run(banned ? 1 : 0, Number(id)); },
    setNote(id, note) { q.setNote.run(String(note || ''), Number(id)); },
    del(id) { q.del.run(Number(id)); },
    log(actor, action, target, detail) {
      q.insLog.run(String(actor), String(action), String(target || ''), String(detail || ''), Date.now());
    },
    logs(limit) {
      return q.logs.all(Math.max(1, Math.min(200, Number(limit) || 60))).map(function (r) {
        return { id: Number(r.id), actor: r.actor, action: r.action, target: r.target, detail: r.detail, ts: Number(r.ts) };
      });
    },
    flush() { /* sqlite 自动落盘 */ }
  };
}

/* ---------------- JSON 兜底 ---------------- */
function openJson() {
  const file = path.join(DATA_DIR, 'plaza.json');
  let data = { users: [], chats: [], seq: 1, chatSeq: 1, adminLog: [] };
  try {
    data = Object.assign(data, JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) { /* 首次启动 */ }
  if (!Array.isArray(data.adminLog)) data.adminLog = [];

  let dirty = false;
  const flush = function () {
    dirty = false;
    try { fs.writeFileSync(file, JSON.stringify(data)); } catch (e) { /* ignore */ }
  };

  return {
    kind: 'json',
    byName(l) { return data.users.find(function (u) { return u.nameLower === String(l); }) || null; },
    byToken(t) { return t ? data.users.find(function (u) { return u.token === String(t); }) || null : null; },
    byId(id) { return data.users.find(function (u) { return u.id === Number(id); }) || null; },
    create(u) {
      const row = {
        id: data.seq++, name: u.name, nameLower: u.nameLower,
        salt: u.salt, hash: u.hash, look: u.look, wallet: null,
        token: u.token, banned: 0, note: '',
        created: u.created, seen: u.seen
      };
      data.users.push(row);
      flush();
      return row;
    },
    setLook(id, look) {
      const u = this.byId(id);
      if (u) { u.look = look; flush(); }
    },
    setWallet(id, wallet) {
      const u = this.byId(id);
      if (u) { u.wallet = wallet; flush(); }
    },
    setToken(id, token) {
      const u = this.byId(id);
      if (u) { u.token = token; flush(); }
    },
    dropToken(id) {
      const u = this.byId(id);
      if (u) { u.token = null; flush(); }
    },
    touch(id, ts) {
      const u = this.byId(id);
      if (u) { u.seen = Number(ts); dirty = true; }
    },
    online(since) {
      return data.users.filter(function (u) { return u.seen >= Number(since); });
    },
    addChat(u, text, ts) {
      const row = { id: data.chatSeq++, name: u.name, text: text, ts: Number(ts) };
      data.chats.push(row);
      if (data.chats.length > 300) data.chats.splice(0, data.chats.length - 300);
      flush();
      return row;
    },
    chatsSince(id) {
      return data.chats.filter(function (c) { return c.id > Number(id); });
    },
    count() { return data.users.length; },
    list(limit, keyword) {
      const lim = Math.max(1, Math.min(500, Number(limit) || 200));
      let arr = data.users.slice();
      if (keyword) {
        const k = String(keyword).toLowerCase();
        arr = arr.filter(function (u) { return u.nameLower.indexOf(k) !== -1; });
      }
      arr.sort(function (a, b) { return (b.seen || 0) - (a.seen || 0); });
      return arr.slice(0, lim).map(function (u) {
        return {
          id: u.id, name: u.name, name_lower: u.nameLower,
          salt: u.salt, hash: u.hash, look: u.look, wallet: u.wallet || null,
          token: u.token || null, banned: u.banned ? 1 : 0, note: u.note || '',
          created: u.created, seen: u.seen || 0
        };
      });
    },
    setPass(id, salt, hash) {
      const u = this.byId(id);
      if (u) { u.salt = salt; u.hash = hash; flush(); }
    },
    setBanned(id, banned) {
      const u = this.byId(id);
      if (u) { u.banned = banned ? 1 : 0; u.token = null; flush(); }
    },
    setNote(id, note) {
      const u = this.byId(id);
      if (u) { u.note = String(note || ''); flush(); }
    },
    del(id) {
      const i = data.users.findIndex(function (u) { return u.id === Number(id); });
      if (i >= 0) { data.users.splice(i, 1); flush(); }
    },
    log(actor, action, target, detail) {
      data.adminLog.push({ id: data.adminLog.length + 1, actor: actor, action: action, target: target || '', detail: detail || '', ts: Date.now() });
      if (data.adminLog.length > 500) data.adminLog.splice(0, data.adminLog.length - 500);
      flush();
    },
    logs(limit) {
      return data.adminLog.slice(-Math.max(1, Math.min(200, Number(limit) || 60))).reverse();
    },
    flush() { if (dirty) flush(); }
  };
}

const store = openSqlite() || openJson();
setInterval(function () { try { store.flush(); } catch (e) { /* ignore */ } }, 2000).unref();

module.exports = store;
