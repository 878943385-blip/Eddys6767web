/* =========================================================
   net.js —— 同屏同步层
   纯静态站没有服务器，这里用 BroadcastChannel 做“同一浏览器多开窗口”
   的实时同步：多个标签页/窗口里的小人会互相看见、互相说话。
   ========================================================= */
(function (global) {
  'use strict';

  const NET = {
    id: 'p-' + Math.random().toString(36).slice(2, 9),
    ch: null,
    ready: false,
    handlers: {},

    init(profile) {
      this.profile = profile;
      if (typeof BroadcastChannel === 'undefined') {
        this.ready = false;
        return false;
      }
      try {
        this.ch = new BroadcastChannel('sixseven-square');
      } catch (e) {
        this.ready = false;
        return false;
      }
      this.ready = true;
      this.ch.onmessage = (ev) => {
        const m = ev.data;
        if (!m || m.id === this.id) return;
        const h = this.handlers[m.type];
        if (h) h(m);
      };
      this.send({ type: 'hello', id: this.id, name: this.profile.name, look: this.profile.look });
      window.addEventListener('beforeunload', () => {
        this.send({ type: 'bye', id: this.id });
        this.close();
      });
      return true;
    },

    on(type, fn) { this.handlers[type] = fn; },

    send(msg) {
      if (!this.ready || !this.ch) return;
      try { this.ch.postMessage(Object.assign({ id: this.id }, msg)); } catch (e) { /* ignore */ }
    },

    sendState(x, y, vx, facing, onGround) {
      this.send({
        type: 'pos',
        name: this.profile.name,
        look: this.profile.look,
        x: Math.round(x), y: Math.round(y),
        vx: Math.round(vx), facing: facing, g: onGround
      });
    },

    sendChat(text) {
      this.send({ type: 'chat', name: this.profile.name, look: this.profile.look, text: text });
    },

    sendLook(look) {
      this.profile.look = look;
      this.send({ type: 'look', name: this.profile.name, look: look });
    },

    close() {
      if (this.ch) { try { this.ch.close(); } catch (e) {} this.ch = null; }
      this.ready = false;
    }
  };

  global.NET = NET;
})(window);
