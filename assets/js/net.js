/* =========================================================
   net.js —— 同屏同步层（对接真后端）
   每 220ms 上报一次自己的位置，顺便取回别人的位置和新消息。
   对外保持和之前一样的接口：init / on / sendState / sendChat / sendLook
   ========================================================= */
(function (global) {
  'use strict';

  const TICK = 220;

  const NET = {
    id: 'me',
    profile: null,
    running: false,
    handlers: {},
    pending: null,     // 待上报的位置
    chatQueue: [],
    since: 0,
    timer: null,
    badCount: 0,
    online: 0,

    on(type, fn) { this.handlers[type] = fn; },

    emit(type, msg) {
      const h = this.handlers[type];
      if (h) {
        try { h(msg); } catch (e) { console.error('[net]', e); }
      }
    },

    init(profile) {
      this.profile = profile;
      if (!global.API || !API.hasToken()) {
        this.running = false;
        return false;
      }
      this.running = true;
      this.badCount = 0;
      this.since = 0;
      this.loop();
      return true;
    },

    async loop() {
      if (!this.running) return;
      const body = { since: this.since };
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

      /* 排队里的消息补发 */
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

      /* 自己是第一个人 -> 让 app 知道现在没别人 */
      this.online = data.online || (users.length + 1);

      users.forEach((u) => {
        if (u.id === meId) return;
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
      this.emit('tick', { online: this.online });
    },

    sendState(x, y, vx, facing, onGround) {
      this.pending = {
        x: Math.round(x), y: Math.round(y),
        vx: Math.round(vx), facing: facing, g: onGround
      };
    },

    sendChat(text) {
      this.chatQueue.push(text);
    },

    sendLook(look) {
      if (this.profile) this.profile.look = look;
      API.saveLook(look).catch(() => {});
    },

    send() { /* 退出由服务端心跳超时处理 */ },

    stop() {
      this.running = false;
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
    },

    close() { this.stop(); }
  };

  global.NET = NET;
})(window);
