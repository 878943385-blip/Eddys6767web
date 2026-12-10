/* =========================================================
   actors.js —— 角色、物理、平台碰撞、AI 邻居
   ========================================================= */
(function (global) {
  'use strict';

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const BOT_NAMES = ['阿桃', '小满', '柿子', '雪花', '布丁', '阿木'];

  const CHAT_LINES = {
    common: ['今天的风好舒服～', '谁在跳？我也想玩', '在这儿待着就不想走了', '有人在吗？', '我跳上去啦！', '这棵树真好看', '刚来，大家好', '有人一起跳吗'],
    spring: ['樱花瓣落我头上了', '春天就该坐这儿发呆', '花开了欸'],
    summer: ['萤火虫出来了', '好热…想喝冰的', '夏天的风是甜的'],
    autumn: ['叶子掉得好快', '秋天最适合翻跟头', '这地儿像橘子味的'],
    winter: ['下雪啦！', '手好冷，但不想走', '踩雪的声音好好听']
  };

  const REPLY_LINES = ['嘿！', '你说得对～', '哈哈哈哈', '我也这么觉得', '（挥挥手）', '一起跳一个？', '欢迎欢迎', '嗯嗯，我在听'];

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

      /* bot AI */
      this.goalX = this.x;
      this.thinkT = rand(0.5, 2.5);
      this.jumpAsk = false;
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

    /* -------- AI 邻居 -------- */
    think(dt, L) {
      this.thinkT -= dt;
      if (this.thinkT > 0) return;
      this.thinkT = rand(1.8, 4.6);
      const r = Math.random();

      if (r < 0.34) {
        /* 上平台看看 */
        const p = L.platforms[Math.floor(Math.random() * L.platforms.length)];
        this.goalX = p.x + p.w / 2;
        this.jumpAsk = true;
      } else if (r < 0.82) {
        this.goalX = clamp(this.x + rand(-0.22, 0.22) * L.W, 20, L.W - 40);
      } else {
        this.goalX = this.x; /* 发呆 */
      }
    }

    botControls(dt, L) {
      this.think(dt, L);
      const dx = this.goalX - this.cx;
      const ctl = { left: false, right: false, jumpPressed: false };
      if (Math.abs(dx) > 22) {
        if (dx > 0) ctl.right = true; else ctl.left = true;
      }
      this.jumpAsk = false;
      if (this.onGround && Math.abs(dx) > 40 && Math.random() < dt * 0.55) this.jumpAsk = true;
      if (this.jumpAsk) { ctl.jumpPressed = true; this.jumpAsk = false; }
      return ctl;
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

  /* -------- 邻居生成 -------- */
  function createBots(L, n) {
    const out = [];
    const total = n || BOT_NAMES.length;
    for (let i = 0; i < total; i++) {
      const b = new Actor({
        id: 'bot-' + i,
        name: BOT_NAMES[i % BOT_NAMES.length],
        look: i === 0 ? { skin: 1, hair: 1, hairColor: 4, outfit: 2, acc: 3 } : AV.randomLook(),
        kind: 'bot'
      });
      b.place(L, 0.12 + (i / total) * 0.76);
      b.thinking = rand(1, 5);
      b.chatT = rand(6, 18);
      out.push(b);
    }
    return out;
  }

  const recent = [];
  function randomLine(season) {
    const pooled = CHAT_LINES.common.concat(CHAT_LINES[season] || []);
    for (let t = 0; t < 8; t++) {
      const line = pooled[Math.floor(Math.random() * pooled.length)];
      if (recent.indexOf(line) === -1) {
        recent.push(line);
        if (recent.length > 4) recent.shift();
        return line;
      }
    }
    return pooled[Math.floor(Math.random() * pooled.length)];
  }

  global.Actors = { Actor, createBots, randomLine, REPLY_LINES, BOT_NAMES, clamp, rand };
})(window);
