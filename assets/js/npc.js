/* =========================================================
   npc.js —— 站在跑酷最顶端云台上的圣诞老人
   - 会挥手、会轻轻晃，头顶有礼物提示
   - 靠近后按 E（或点他）可以领当天的金币
   ========================================================= */
(function (global) {
  'use strict';

  const AV = global.AV;
  const cInk = '#3d2b20';
  const RED = '#e0453f';
  const RED2 = '#c53a35';
  const WHITE = '#fffdf7';
  const SKIN = '#ffe0c7';
  const BOOT = '#3b2b26';

  const NPC = {
    santa: null,
    hint: '',        /* 头顶那行小字，由 app 设置 */

    create(L) {
      let p = null;
      for (let i = 0; i < L.platforms.length; i++) {
        if (L.platforms[i].type === 'cloud') p = L.platforms[i];
      }
      if (!p) p = L.platforms[L.platforms.length - 1];
      const h = Math.round(Math.max(72, Math.min(112, L.H * 0.125)));
      const w = Math.round(h * 0.58);
      this.santa = {
        x: Math.round(p.x + p.w * 0.62 - w / 2),
        y: p.y - h,
        w: w, h: h,
        plat: p
      };
      return this.santa;
    },

    resize(L) {
      const h = Math.round(Math.max(72, Math.min(112, L.H * 0.125)));
      if (!this.santa) return this.create(L);
      let p = this.santa.plat;
      for (let i = 0; i < L.platforms.length; i++) {
        if (L.platforms[i].type === 'cloud') p = L.platforms[i];
      }
      const w = Math.round(h * 0.58);
      this.santa = { x: Math.round(p.x + p.w * 0.62 - w / 2), y: p.y - h, w: w, h: h, plat: p };
      return this.santa;
    },

    cx() { return this.santa ? this.santa.x + this.santa.w / 2 : 0; },
    feet() { return this.santa ? this.santa.y + this.santa.h : 0; },

    /* 玩家是不是站在他这朵云上（或者就贴着他） */
    near(actor) {
      if (!this.santa || !actor) return false;
      const s = this.santa;
      const p = s.plat;
      const cx = actor.x + actor.w / 2;
      const feet = actor.y + actor.h;
      const onCloud = Math.abs(feet - p.y) < 28 && cx > p.x - 12 && cx < p.x + p.w + 12;
      const close = Math.abs(cx - this.cx()) < s.w * 0.9 + 40 && Math.abs(feet - this.feet()) < 62;
      return onCloud || close;
    },

    hitTest(mx, my) {
      const s = this.santa;
      if (!s) return false;
      return mx > s.x - 14 && mx < s.x + s.w + 14 && my > s.y - 16 && my < s.y + s.h + 8;
    },

    draw(c, t, opts) {
      const s = this.santa;
      if (!s) return;
      opts = opts || {};
      drawSanta(c, s, t, opts);
    }
  };

  function drawSanta(c, o, t, opts) {
    const s = o.h / 70;
    const cx = o.x + o.w / 2;
    const fy = o.y + o.h;
    const bob = Math.sin(t * 2.0) * 1.5;
    const wave = Math.sin(t * 3.1) * 0.34;

    /* 影子 */
    c.save();
    c.globalAlpha = 0.16;
    c.fillStyle = '#2b1d14';
    c.beginPath();
    c.ellipse(cx, fy + 1.5 * s, o.w * 0.52, 4.6 * s, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();

    c.save();
    c.translate(cx, fy);
    c.scale(s, s);
    c.translate(0, -bob);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.lineWidth = 2.6;
    c.strokeStyle = cInk;

    /* 腿 + 靴 */
    [-7.4, 7.4].forEach(function (x) {
      c.save();
      c.translate(x, -14);
      AV.rr(c, -4.4, 0, 8.8, 11, 4.2);
      c.fillStyle = RED2; c.fill(); c.stroke();
      AV.rr(c, -5.2, 9.4, 10.6, 5.6, 2.8);
      c.fillStyle = BOOT; c.fill(); c.stroke();
      c.restore();
    });

    /* 大衣 */
    c.beginPath();
    c.moveTo(-14.2, -15);
    c.quadraticCurveTo(-16.6, -30, -13.4, -37);
    c.lineTo(13.4, -37);
    c.quadraticCurveTo(16.6, -30, 14.2, -15);
    c.closePath();
    c.fillStyle = RED; c.fill(); c.stroke();

    /* 下摆白毛 */
    AV.rr(c, -14.6, -19, 29.2, 6.4, 3.2);
    c.fillStyle = WHITE; c.fill(); c.stroke();

    /* 腰带 + 金扣 */
    AV.rr(c, -14.2, -29.6, 28.4, 6.6, 2.4);
    c.fillStyle = '#3b2b26'; c.fill(); c.stroke();
    AV.rr(c, -4.2, -30.8, 8.4, 8.8, 2.4);
    c.fillStyle = '#ffcf5c'; c.fill(); c.stroke();

    /* 大衣中缝与扣子 */
    c.strokeStyle = 'rgba(61,43,32,.35)';
    c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(0, -37); c.lineTo(0, -19.6); c.stroke();
    c.strokeStyle = cInk; c.lineWidth = 2.6;
    [-23.6, -19.2].forEach(function (y) {
      c.beginPath(); c.arc(0, y, 1.7, 0, Math.PI * 2);
      c.fillStyle = WHITE; c.fill();
    });

    /* 左手（扶着腰带） */
    c.save();
    c.translate(-13, -32);
    c.rotate(0.5);
    AV.rr(c, -3.4, 0, 7, 11, 3.4);
    c.fillStyle = RED; c.fill(); c.stroke();
    AV.rr(c, -3.8, 9.4, 7.8, 4.4, 2.2);
    c.fillStyle = WHITE; c.fill(); c.stroke();
    c.restore();

    /* 右手（挥手） */
    c.save();
    c.translate(13, -33);
    c.rotate(-0.5 + wave);
    AV.rr(c, -3.4, -10.5, 7, 12, 3.4);
    c.fillStyle = RED; c.fill(); c.stroke();
    AV.rr(c, -3.8, -12.4, 7.8, 4.4, 2.2);
    c.fillStyle = WHITE; c.fill(); c.stroke();
    c.beginPath(); c.arc(0, -14.6, 3.2, 0, Math.PI * 2);
    c.fillStyle = SKIN; c.fill(); c.stroke();
    c.restore();

    /* 围脖 */
    AV.rr(c, -9.6, -41.4, 19.2, 5.8, 2.9);
    c.fillStyle = WHITE; c.fill(); c.stroke();

    /* 头 */
    c.beginPath();
    c.arc(0, -52, 14.4, 0, Math.PI * 2);
    c.fillStyle = SKIN; c.fill(); c.stroke();
    /* 耳朵 */
    [-14.2, 14.2].forEach(function (x) {
      c.beginPath(); c.arc(x, -50.5, 2.8, 0, Math.PI * 2);
      c.fillStyle = SKIN; c.fill(); c.stroke();
    });

    /* 眼睛 + 眉毛 */
    [-5, 5].forEach(function (x) {
      c.beginPath(); c.ellipse(x, -55, 2.1, 2.6, 0, 0, Math.PI * 2);
      c.fillStyle = '#2b211c'; c.fill();
      c.beginPath(); c.arc(x - 0.7, -56, 0.8, 0, Math.PI * 2);
      c.fillStyle = 'rgba(255,255,255,.95)'; c.fill();
    });
    c.strokeStyle = WHITE; c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(-7.6, -59.6); c.quadraticCurveTo(-5, -61.4, -2.6, -59.8);
    c.moveTo(2.6, -59.8); c.quadraticCurveTo(5, -61.4, 7.6, -59.6);
    c.stroke();
    c.strokeStyle = cInk; c.lineWidth = 2.6;

    /* 腮红 + 鼻子 */
    c.globalAlpha = 0.45;
    c.fillStyle = '#ff8fa3';
    [-9.4, 9.4].forEach(function (x) {
      c.beginPath(); c.ellipse(x, -47.6, 2.8, 1.9, 0, 0, Math.PI * 2); c.fill();
    });
    c.globalAlpha = 1;
    c.beginPath(); c.arc(0, -50.4, 2.9, 0, Math.PI * 2);
    c.fillStyle = '#f2a08a'; c.fill(); c.stroke();

    /* 大胡子（盖住下半张脸） */
    c.beginPath();
    c.moveTo(-13.6, -49.5);
    c.quadraticCurveTo(-13, -37, -6.5, -35.5);
    c.quadraticCurveTo(-3.4, -32.6, 0, -35.2);
    c.quadraticCurveTo(3.4, -32.6, 6.5, -35.5);
    c.quadraticCurveTo(13, -37, 13.6, -49.5);
    c.quadraticCurveTo(9, -44, 0, -44.4);
    c.quadraticCurveTo(-9, -44, -13.6, -49.5);
    c.closePath();
    c.fillStyle = WHITE; c.fill(); c.stroke();
    /* 胡子上的几道褶 */
    c.strokeStyle = 'rgba(61,43,32,.18)';
    c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(-5, -40.6); c.quadraticCurveTo(-3, -36.6, -5.4, -34.8); c.stroke();
    c.beginPath(); c.moveTo(5, -40.6); c.quadraticCurveTo(3, -36.6, 5.4, -34.8); c.stroke();
    c.strokeStyle = cInk; c.lineWidth = 2.6;

    /* 小胡子 */
    c.beginPath();
    c.moveTo(-6.6, -46.4);
    c.quadraticCurveTo(-3.2, -43.4, 0, -46);
    c.quadraticCurveTo(3.2, -43.4, 6.6, -46.4);
    c.quadraticCurveTo(3.2, -45.6, 0, -47.6);
    c.quadraticCurveTo(-3.2, -45.6, -6.6, -46.4);
    c.closePath();
    c.fillStyle = WHITE; c.fill(); c.stroke();

    /* 圣诞帽 */
    c.beginPath();
    c.moveTo(-15, -63);
    c.quadraticCurveTo(-13.4, -77, 2, -79);
    c.quadraticCurveTo(14.4, -80, 15, -70.4);
    c.quadraticCurveTo(8.4, -73.6, 5.8, -65);
    c.lineTo(-15, -63);
    c.closePath();
    c.fillStyle = RED; c.fill(); c.stroke();
    AV.rr(c, -15.8, -66.6, 31.6, 6.2, 3.1);
    c.fillStyle = WHITE; c.fill(); c.stroke();
    c.beginPath(); c.arc(15.8, -70.6, 4.4, 0, Math.PI * 2);
    c.fillStyle = WHITE; c.fill(); c.stroke();

    c.restore();

    /* 名牌 */
    AV.nameTag(c, '圣诞老人', cx, o.y - 8 * s, 'rgba(197,58,53,.86)');

    /* 头顶提示：能领的时候给个晃动的礼物条（太靠上就挂到脚下） */
    const topY = o.y - 22 * s;
    const below = topY < 100;
    if (opts.hint) {
      const bounce = Math.sin(t * 3) * 3;
      AV.bubble(c, opts.hint, cx, below ? (o.y + o.h + 4) : (topY + bounce),
        { maxW: 160, below: below, screenW: (global.innerWidth || 800) });
    } else if (opts.canClaim && o.y > 128) {
      const bounce = Math.sin(t * 3) * 3;
      const label = '🎁 今日金币';
      c.save();
      c.font = '800 12px -apple-system, "PingFang SC", sans-serif';
      const w = c.measureText(label).width + 18;
      AV.rr(c, cx - w / 2, o.y - 30 * s + bounce, w, 22, 11);
      c.fillStyle = '#ffcf5c'; c.fill();
      c.strokeStyle = cInk; c.lineWidth = 2.2; c.stroke();
      c.fillStyle = '#5a3d14';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(label, cx, o.y - 30 * s + 11 + bounce);
      c.restore();
    }
  }

  global.NPC = NPC;
})(window);
