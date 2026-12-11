/* =========================================================
   net.js —— 同屏同步层

   两种模式，接口一致（init / on / sendState / sendChat / sendLook）：
   · server：每 220ms 上报位置给后端，顺便取回别人的位置和新消息
   · local ：没有后端时（GitHub Pages 等纯静态环境），
             用 BroadcastChannel 在同一个浏览器的多个标签页之间同步，
             关掉页面就下线。跨设备真联机仍需要后端。
   ========================================================= */
(function (global) {
  'use strict';

  const TICK = 220;
  const CHANNEL = 'sq6767.plaza';

  const NET = {
    id: 'me',
    profile: null,
    running: false,
    handlers: {},
    pending: null,
    chatQueue: [],
    since: 0,
    annSeen: 0,
    timer: null,
    badCount: 0,
    online: 0,

    /* 本机模式用的字段 */
    local: false,
    chan: null,
    peers: new Map(),
    storageHandler: null,

    on(type, fn) { this.handlers[type] = fn; },

    emit(type, msg) {
      const h = this.handlers[type];
      if (h) {
        try { h(msg); } catch (e) { console.error('[net]', e); }
      }
    },

    init(profile) {
      this.profile = profile;
      this.stop();

      /* 还不知道有没有后端：等探测结果再正式连 */
      if (!global.API || API.mode === 'unknown') {
        if (!global.API) return false;
        API.ready().then(() => { if (this.profile === profile) this.init(profile); });
        return true;
      }

      if (API.mode === 'local') {
        this.startLocal();
        return true;
      }

      if (!API.hasToken()) return false;
      this.running = true;
      this.badCount = 0;
      this.since = 0;
      this.loop();
      return true;
    },

    /* ================= 服务器模式 ================= */
    async loop() {
      if (!this.running || this.local) return;
      const body = { since: this.since, annSeen: this.annSeen || 0 };
      if (this.pending) {
        body.x = this.pending.x;
        body.y = this.pending.y;
        body.vx = this.pending.vx;
        body.facing = this.pending.facing;
        body.g = this.pending.g;
        this.pending = null;
      }
      const queue = this.chatQueue;
      this.chatQueue = [];

      let data = null;
      try {
        data = await API.sync(body);
        this.badCount = 0;
      } catch (err) {
        if (err && (err.code === 'kicked' || err.code === 'banned')) {
          this.stop();
          if (global.API) API.clearToken();
          this.emit('kicked', { reason: err.code });
          return;
        }
        if (err && (err.code === 'no_session' || err.status === 401)) {
          this.stop();
          this.emit('lost');
          return;
        }
        this.badCount++;
        this.emit('offline', { tries: this.badCount });
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => this.loop(), this.badCount > 4 ? 2000 : TICK);
        return;
      }

      this.apply(data);

      for (let i = 0; i < queue.length; i++) {
        API.chat(queue[i]).catch(() => {});
      }

      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.loop(), TICK);
    },

    apply(data) {
      if (!data) return;
      const meId = String(data.me && data.me.id);
      const users = data.users || [];

      this.online = data.online || (users.length + 1);

      users.forEach((u) => {
        if (String(u.id) === meId) return;
        this.emit('pos', {
          id: u.id, name: u.name, look: u.look,
          x: u.x, y: u.y, vx: u.vx, facing: u.facing, g: u.g
        });
      });

      (data.chats || []).forEach((c) => {
        if (c.id > this.since) this.since = c.id;
        this.emit('chat', { id: c.id, name: c.name, text: c.text });
      });

      if (data.me && data.me.look) this.emit('mylook', data.me.look);
      if (data.me && data.me.wallet) this.emit('wallet', data.me.wallet);
      if (data.cmd) this.emit('cmd', data.cmd);
      if (data.ann && data.ann.id > (this.annSeen || 0)) {
        this.annSeen = data.ann.id;
        this.emit('ann', data.ann);
      }
      this.emit('tick', { online: this.online });
    },

    /* ================= 本机模式（同浏览器多标签） ================= */
    startLocal() {
      this.local = true;
      this.running = true;
      this.id = 'L' + Math.random().toString(36).slice(2, 8);
      this.peers.clear();
      this.pending = null;
      this.chatQueue = [];
      this.online = 1;
      /* 本机模式没有服务端，公告写在 localStorage 里，进来时先记住已有的，别重放旧的 */
      try {
        const a = JSON.parse(localStorage.getItem('sq6767.ann') || 'null');
        if (a && a.id) this.annSeen = a.id;
      } catch (e) { /* ignore */ }

      if (typeof BroadcastChannel === 'function') {
        try {
          this.chan = new BroadcastChannel(CHANNEL);
          this.chan.onmessage = (ev) => this.onLocal(ev.data);
        } catch (e) { this.chan = null; }
      }

      /* 老浏览器兜底：storage 事件 */
      if (!this.chan) {
        this.storageHandler = (ev) => {
          if (ev.key !== CHANNEL || !ev.newValue) return;
          try { this.onLocal(JSON.parse(ev.newValue)); } catch (e) {}
        };
        window.addEventListener('storage', this.storageHandler);
      }

      window.addEventListener('beforeunload', () => this.bye());

      this.localTick();
    },

    postLocal(msg) {
      msg.from = this.id;
      if (this.chan) {
        try { this.chan.postMessage(msg); return; } catch (e) {}
      }
      try { localStorage.setItem(CHANNEL, JSON.stringify(msg)); } catch (e) {}
    },

    localTick() {
      if (!this.local || !this.running) return;
      const p = this.pending;
      this.pending = null;
      const prof = this.profile || {};
      if (p) {
        this.postLocal({
          t: 'pos', id: this.id, name: prof.name, look: prof.look,
          x: p.x, y: p.y, vx: p.vx, facing: p.facing, g: p.g
        });
      }
      /* 别人已经走掉的，掉线 */
      const now = Date.now();
      let changed = false;
      this.peers.forEach((v, k) => {
        if (now - v.at > 8000) { this.peers.delete(k); changed = true; }
      });
      this.online = this.peers.size + 1;
      if (changed) this.emit('tick', { online: this.online });

      /* 本机后台发的公告 */
      try {
        const a = JSON.parse(localStorage.getItem('sq6767.ann') || 'null');
        if (a && a.text && a.id > (this.annSeen || 0)) {
          this.annSeen = a.id;
          this.emit('ann', a);
        }
      } catch (e) { /* ignore */ }

      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.localTick(), TICK);
    },

    onLocal(m) {
      if (!m || m.from === this.id) return;

      if (m.t === 'pos') {
        this.peers.set(m.from, { at: Date.now() });
        this.emit('pos', {
          id: m.from, name: m.name, look: m.look,
          x: m.x, y: m.y, vx: m.vx, facing: m.facing, g: m.g
        });
        this.online = this.peers.size + 1;
        this.emit('tick', { online: this.online });
        return;
      }

      if (m.t === 'chat') {
        this.emit('chat', { id: Date.now(), name: m.name, text: m.text });
        return;
      }

      /* 本机后台下发的指令：按昵称找目标 */
      if (m.t === 'ctl') {
        const cmd = m.cmd;
        const prof = this.profile || {};
        if (cmd && cmd.name && prof.name &&
          String(cmd.name).toLowerCase() === String(prof.name).toLowerCase()) {
          this.emit('cmd', cmd);
        }
        return;
      }

      if (m.t === 'bye') {
        if (this.peers.delete(m.from)) {
          this.online = this.peers.size + 1;
          this.emit('tick', { online: this.online });
        }
      }
    },

    bye() {
      if (!this.local) return;
      this.postLocal({ t: 'bye', id: this.id });
    },

    /* ================= 对外动作 ================= */
    sendState(x, y, vx, facing, onGround) {
      this.pending = {
        x: Math.round(x), y: Math.round(y),
        vx: Math.round(vx), facing: facing, g: onGround
      };
    },

    sendChat(text) {
      if (this.local) {
        const prof = this.profile || {};
        this.postLocal({ t: 'chat', name: prof.name, text: text });
        return;
      }
      this.chatQueue.push(text);
    },

    sendLook(look) {
      if (this.profile) this.profile.look = look;
      if (this.local) return;
      API.saveLook(look).catch(() => {});
    },

    send() { /* 退出由心跳超时 / bye 处理 */ },

    stop() {
      if (this.local) this.bye();
      this.running = false;
      this.local = false;
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      if (this.chan) {
        try { this.chan.close(); } catch (e) {}
        this.chan = null;
      }
      if (this.storageHandler) {
        window.removeEventListener('storage', this.storageHandler);
        this.storageHandler = null;
      }
    },

    close() { this.stop(); }
  };

  global.NET = NET;
})(window);
