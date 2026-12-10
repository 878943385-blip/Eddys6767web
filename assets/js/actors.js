/* =========================================================
   actors.js —— 角色、物理、平台碰撞
   ========================================================= */
(function (global) {
  'use strict';

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  class Actor {
    constructor(o) {
      o = o || {};
      this.id = o.id || ('a' + Math.random().toString(36).slice(2, 8));
      this.name = o.name || '路人';
      this.look = AV.norm(o.look);
      this.kind = o.kind || 'bot';
      this.isLocal = !!o.isLocal;

      this.x = o.x || 0;
      this.y = o.y || 0;
      this.w = 0; this.h = 0;
      this.vx = 0; this.vy = 0;
      this.onGround = true;
      this.jumps = 0;
      this.facing = o.facing || 1;
      this.walk = 0;
      this.blink = 0;
      this.blinkT = rand(2, 6);
      this.bubble = null;

      /* 远程插值目标 */
      this.tx = null; this.ty = null; this.tvx = 0;
    }

    resize(L) {
      this.h = Math.round(clamp(L.H * 0.098, 54, 86));
      this.w = Math.round(this.h * 0.6);
      this.x = clamp(this.x, 6, L.W - this.w - 6);
      if (this.onGround) this.y = L.groundY - this.h;
      else this.y = clamp(this.y, 0, L.groundY - this.h);
    }

    place(L, fx) {
      this.resize(L);
      this.x = clamp((fx == null ? 0.5 : fx) * L.W - this.w / 2, 6, L.W - this.w - 6);
      this.y = L.groundY - this.h;
      this.onGround = true;
    }

    get headTop() { return this.y + 2; }
    get cx() { return this.x + this.w / 2; }
    get bottom() { return this.y + this.h; }

    say(text, secs) {
      this.bubble = { text: text, born: performance.now(), until: performance.now() + (secs || 5) * 1000 };
    }

    /* -------- 物理步进 -------- */
    step(dt, L, ctl) {
      const k = L.k;
      const G = 2400 * k;
      const SPD = 310 * k;
      const JV = 830 * k;
      const MAXFALL = 1700 * k;

      const dir = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
      const target = dir * SPD;
      this.vx += (target - this.vx) * Math.min(1, dt * 16);
      if (Math.abs(this.vx) < 4) this.vx = 0;

      if (ctl.jumpPressed) {
        if (this.onGround) {
          this.vy = -JV;
          this.onGround = false;
          this.jumps = 1;
        } else if (this.jumps < 2) {
          this.vy = -JV * 0.92;
          this.jumps = 2;
        }
      }

      this.vy = Math.min(this.vy + G * dt, MAXFALL);

      const prevBottom = this.bottom;
      this.x += this.vx * dt;
      if (this.x < 6) { this.x = 6; this.vx = 0; }
      if (this.x > L.W - this.w - 6) { this.x = L.W - this.w - 6; this.vx = 0; }
      this.y += this.vy * dt;

      if (dir) this.facing = dir;
      else if (Math.abs(this.vx) > 20) this.facing = this.vx > 0 ? 1 : -1;

      const wasAir = !this.onGround;
      this.onGround = false;

      /* 平台：单向落地 */
      if (this.vy >= 0) {
        for (let i = 0; i < L.platforms.length; i++) {
          const p = L.platforms[i];
          const overlapX = this.x + this.w - 6 > p.x && this.x + 6 < p.x + p.w;
          if (!overlapX) continue;
          const feet = this.bottom;
          if (prevBottom <= p.y + 3 && feet >= p.y) {
            this.y = p.y - this.h;
            this.onGround = true;
            this.jumps = 0;
            if (p.type === 'bounce') {
              this.vy = -1280 * k;
              this.onGround = false;
              this.jumps = 1;
              p.flash = 1;
              if (ctl.onBounce) ctl.onBounce(this, p);
            } else {
              this.vy = 0;
              if (p.type === 'block') {
                if (wasAir) {
                  p.pop = 1;
                  if (ctl.onBlock) ctl.onBlock(this, p);
                }
              } else if (wasAir && ctl.onLand) {
                ctl.onLand(this, p);
              }
            }
            break;
          }
        }
      }

      /* 地面 */
      if (this.bottom >= L.groundY) {
        this.y = L.groundY - this.h;
        if (!this.onGround) {
          this.onGround = true;
          this.jumps = 0;
          if (wasAir && ctl.onLand) ctl.onLand(this, null);
        }
        this.vy = 0;
      }

      /* 动画状态 */
      if (this.onGround && Math.abs(this.vx) > 14) {
        this.walk += dt * (6 + Math.abs(this.vx) * 0.022);
      }
      this.blinkT -= dt;
      if (this.blinkT <= 0) {
        this.blink = 1;
        this.blinkT = rand(2.2, 6.5);
      }
      if (this.blink > 0) this.blink = Math.max(0, this.blink - dt * 7);
      if (this.bubble && performance.now() > this.bubble.until) this.bubble = null;
    }

    /* -------- 远程平滑 -------- */
    applyRemote(x, y, vx, facing, onGround) {
      this.tx = x; this.ty = y; this.tvx = vx;
      if (facing) this.facing = facing;
      this.remoteGround = onGround;
    }

    smooth(dt) {
      if (this.tx == null) return;
      const f = Math.min(1, dt * 12);
      const dx = this.tx - this.x;
      this.x += dx * f;
      this.y += (this.ty - this.y) * f;
      this.vx = this.tvx || 0;
      this.onGround = this.remoteGround !== false;
      if (this.onGround && Math.abs(this.vx) > 14) this.walk += dt * (6 + Math.abs(this.vx) * 0.02);
      this.blinkT -= dt;
      if (this.blinkT <= 0) { this.blink = 1; this.blinkT = rand(2.2, 6.5); }
      if (this.blink > 0) this.blink = Math.max(0, this.blink - dt * 7);
      if (this.bubble && performance.now() > this.bubble.until) this.bubble = null;
    }

    /* -------- 绘制 -------- */
    draw(c, L) {
      if (this.isLocal) {
        /* 自己的脚下一个小光圈，方便找到自己 */
        c.save();
        c.globalAlpha = 0.5 + Math.sin(performance.now() / 380) * 0.12;
        c.strokeStyle = '#ff7a9c';
        c.lineWidth = 2.5;
        c.beginPath();
        c.ellipse(this.cx, this.y + this.h + 3, this.w * 0.55, 8, 0, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }

      AV.draw(c, {
        x: this.x, y: this.y, w: this.w, h: this.h,
        look: this.look, facing: this.facing, vx: this.vx, vy: this.vy,
        onGround: this.onGround, walk: this.walk, blink: this.blink
      });

      AV.nameTag(c, this.name, this.cx, this.headTop - 2,
        this.isLocal ? 'rgba(232,95,131,.92)' : 'rgba(61,43,32,.66)');

      if (this.bubble) {
        const left = (this.bubble.until - performance.now()) / 1000;
        const fade = left > 3.4 ? 1 : Math.max(0, left / 3.4);
        AV.bubble(c, this.bubble.text, this.cx, this.headTop - 22, { screenW: L.W, fade: fade, maxW: 190 });
      }
    }
  }

  global.Actors = { Actor, clamp, rand };
})(window);
