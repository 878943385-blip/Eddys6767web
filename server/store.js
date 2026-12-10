/* =========================================================
   store.js —— 真正的持久化：优先 SQLite（node:sqlite），
   运行环境不支持时降级为 JSON 文件，接口保持一致。
   ========================================================= */
'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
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
    count: db.prepare('SELECT COUNT(*) AS c FROM users')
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
    flush() { /* sqlite 自动落盘 */ }
  };
}

/* ---------------- JSON 兜底 ---------------- */
function openJson() {
  const file = path.join(DATA_DIR, 'plaza.json');
  let data = { users: [], chats: [], seq: 1, chatSeq: 1 };
  try {
    data = Object.assign(data, JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) { /* 首次启动 */ }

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
        token: u.token, created: u.created, seen: u.seen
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
    flush() { if (dirty) flush(); }
  };
}

const store = openSqlite() || openJson();
setInterval(function () { try { store.flush(); } catch (e) { /* ignore */ } }, 2000).unref();

module.exports = store;
