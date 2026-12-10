/* =========================================================
   minefield.js —— 雷区小队（团队闯关 · 第一关）
   · 4 个人一条铁链，身后拖着补给车厢
   · 每人肩上一台转得很慢的雷达，扫到才看得见地雷
   · 带队穿过今日雷区，走到尽头爬上装甲车厢 = 通关
   · 每天第一次通关 +25 金币，之后 +8（直接进商城钱包）
   ========================================================= */
(function (global) {
  'use strict';

  const AV = global.AV;
  const $ = function (s) { return document.querySelector(s); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const TAU = Math.PI * 2;

  const CFG = {
    worldW: 3400,        /* 雷区总长（世界坐标） */
    startX: 200,         /* 出生点 */
    doorX: 3140,         /* 车厢门口 */
    mineFrom: 700,
    mineTo: 2960,

    spacing: 27,         /* 铁链间距（会按身高自动调整） */
    speed: 208,
    jumpV: 690,
    grav: 1150,

    mineR: 12,           /* 踩上就会炸的半径 */
    radarR: 182,         /* 雷达半径 */
    spin: 0.92,          /* 基础转速（弧度/秒）—— 故意很慢 */
    sweep: 0.34,         /* 扫描扇形半角 */
    boostMul: 3.2,
    heatUp: 0.62,
    heatCool: 0.8,

    hearts: 3,
    stormStart: -1150,   /* 沙暴从左边压过来 */
    stormSpeed: 58,

    names: ['阿岩', '小穗', '老K', '铁头', '豆子', '麦子', '阿灯', '铁皮', '小满', '大橙']
  };

  const STORE_KEY = 'sq6767.raid';

  /* ---------------- 小工具 ---------------- */
  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function n1(i) { const x = Math.sin(i * 127.1) * 43758.5453; return x - Math.floor(x); }

  function dayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function clock(sec) {
    sec = Math.max(0, Math.floor(sec));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }
  function normA(a) {
    while (a > Math.PI) a -= TAU;
    while (a < -Math.PI) a += TAU;
    return a;
  }

  function stats() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const o = raw ? JSON.parse(raw) : null;
      return {
        firstDay: (o && o.firstDay) || '',
        clears: Number(o && o.clears) | 0,
        best: Number(o && o.best) || 0,
        played: Number(o && o.played) | 0
      };
    } catch (e) {
      return { firstDay: '', clears: 0, best: 0, played: 0 };
    }
  }
  function saveStats(s) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch (e) { /* 无痕模式 */ }
  }

  /* ---------------- 状态 ---------------- */
  const G = {
    open: false, raf: 0, last: 0, DPR: 1,
    W: 0, H: 0, k: 1, groundY: 0, mh: 60, spacing: 27,
    cam: 0, camTarget: 0, t: 0, time: 0,

    state: 'idle',            /* idle | ready | run | win | lose */
    members: [], mines: [], parts: [], rings: [], stars: [],
    cartX: 0, wheel: 0,
    stormX: 0, stormT: 0,

    keys: { left: false, right: false },
    jumpQ: false, boost: false,
    hearts: 3, heat: 0, over: false,
    stun: 0, hurtT: 0, hurtFlash: 0, shake: 0, invuln: 0, airJump: 0,
    winT: 0, loseT: 0, cardShown: false,
    result: null, bonus: 0, ctx: null
  };

  /* ---------------- 建立 */
  function teamLook(rng) {
    return {
      skin: Math.floor(rng() * AV.SKINS.length),
      hair: Math.floor(rng() * AV.HAIR_NAMES.length),
      hairColor: Math.floor(rng() * AV.HAIR_COLORS.length),
      outfit: Math.floor(rng() * AV.FREE_OUTFITS),
      acc: Math.floor(rng() * AV.FREE_ACC)
    };
  }

  function makeMembers(rng) {
    const me = (global.App && global.App.me) ? global.App.me : null;
    const myLook = me ? AV.norm(me.look) : AV.randomLook();
    const mh = G.mh;
    const out = [];
    const pool = CFG.names.slice();
    for (let i = 0; i < 4; i++) {
      let name = '队友';
      if (i === 0) {
        name = '你';
      } else if (pool.length) {
        name = pool.splice(Math.floor(rng() * pool.length), 1)[0];
      }
      out.push({
        you: i === 0,
        name: name,
        look: i === 0 ? myLook : AV.norm(teamLook(rng)),
        x: CFG.startX - i * G.spacing,
        y: G.groundY - mh,
        h: mh, w: Math.round(mh * 0.6),
        vy: 0, vx: 0, onGround: true,
        walk: 0, blink: 0, blinkT: 1 + rng() * 4,
        angle: 0.55 + i * (TAU / 4) + rng() * 0.35,
        facing: 1, alpha: 1, found: 0, ping: 0
      });
    }
    return out;
  }

  function buildMines(rng) {
    const list = [];
    let x = CFG.mineFrom + rng() * 80;
    while (x < CFG.mineTo) {
      /* 前半段最多 2 颗，后半段偶尔来一串 3 颗 */
      const n = 1 + Math.floor(rng() * 2);          /* 1~2 颗一串 */
      for (let k = 0; k < n; k++) {
        list.push({
          x: x + k * (22 + rng() * 4),
          seen: false, boom: false, ping: 0, seenAt: 0
        });
      }
      x += n * 24 + 200 + rng() * 140;
    }
    return list;
  }

  function buildStars(rng) {
    const s = [];
    for (let i = 0; i < 46; i++) {
      s.push({
        x: rng(), y: 0.06 + rng() * 0.52,
        r: 0.7 + rng() * 1.6,
        a: 0.35 + rng() * 0.55,
        sp: 0.7 + rng() * 1.6,
        ph: rng() * TAU
      });
    }
    return s;
  }

  function setup() {
    const seed = dayKey();
    const rng = mulberry32(hashSeed('raid#' + seed));
    G.members = makeMembers(rng);
    G.mines = buildMines(rng);
    G.stars = buildStars(rng);
    resetRun();
    G.state = 'ready';
  }

  function resetRun() {
    G.state = 'run';
    G.time = 0;
    G.hearts = CFG.hearts;
    G.stormX = CFG.stormStart;
    G.heat = 0; G.over = false; G.boost = false;
    G.stun = 0.35; G.hurtT = 0; G.hurtFlash = 0; G.shake = 0; G.invuln = 0;
    G.winT = 0; G.loseT = 0; G.cardShown = false;
    G.result = null; G.bonus = 0;
    G.parts.length = 0; G.rings.length = 0;
    G.jumpQ = false;
    G.keys.left = G.keys.right = false;

    for (let i = 0; i < G.mines.length; i++) {
      const mi = G.mines[i];
      mi.seen = false; mi.boom = false; mi.ping = 0; mi.seenAt = 0;
    }
    for (let i = 0; i < G.members.length; i++) {
      const m = G.members[i];
      m.h = G.mh; m.w = Math.round(G.mh * 0.6);
      m.x = CFG.startX - i * G.spacing;
      m.y = G.groundY - m.h;
      m.vy = 0; m.vx = 0; m.onGround = true;
      m.alpha = 1; m.walk = 0; m.found = 0; m.ping = 0;
      m.angle = 0.55 + i * (TAU / 4);
      m.facing = 1;
    }
    G.cartX = CFG.startX - 108;
    G.cam = 0; G.camTarget = 0;
    G.wheel = 0;
  }

  /* ---------------- 尺寸 ---------------- */
  function resize() {
    const c = $('#raidStage');
    if (!c) return;
    G.DPR = Math.min(2.5, window.devicePixelRatio || 1);
    G.W = Math.max(320, Math.floor(window.innerWidth));
    G.H = Math.max(340, Math.floor(window.innerHeight));
    c.width = Math.floor(G.W * G.DPR);
    c.height = Math.floor(G.H * G.DPR);
    c.style.width = G.W + 'px';
    c.style.height = G.H + 'px';
    G.ctx = c.getContext('2d');
    G.ctx.setTransform(G.DPR, 0, 0, G.DPR, 0, 0);

    G.k = clamp(G.H / 800, 0.78, 1.32);
    G.groundY = Math.round(G.H * 0.795);
    G.mh = Math.round(clamp(G.H * 0.115, 52, 88));
    G.spacing = Math.round(clamp(G.mh * 0.4, 20, 40));

    if (G.members.length) {
      for (let i = 0; i < G.members.length; i++) {
        const m = G.members[i];
        m.h = G.mh;
        m.w = Math.round(G.mh * 0.6);
        if (m.onGround) m.y = G.groundY - m.h;
      }
    }
  }

  /* ---------------- 伤害 / 结算 ---------------- */
  function hurt() {
    G.hearts -= 1;
    G.hurtFlash = 1;
    if (G.hearts <= 0) {
      G.hearts = 0;
      lose();
    }
  }

  function boom(mi, m) {
    mi.boom = true;
    mi.seen = true;
    G.shake = 1;
    G.stun = 0.55;
    G.invuln = 1.1;
    m.vy = -280;
    m.onGround = false;

    /* 整条队伍被震退一点 */
    for (let i = 0; i < G.members.length; i++) {
      G.members[i].x = Math.max(70, G.members[i].x - 18);
    }

    for (let i = 0; i < 26; i++) {
      const a = Math.random() * TAU;
      const s = 60 + Math.random() * 250;
      G.parts.push({
        x: mi.x, y: G.groundY - 8,
        vx: Math.cos(a) * s, vy: Math.sin(a) * s - 110,
        life: 0.45 + Math.random() * 0.55, max: 1,
        size: 1.6 + Math.random() * 3.4,
        color: Math.random() < 0.55 ? '#ffb347' : '#e05a4f',
        grav: 1500
      });
    }
    G.rings.push({ x: mi.x, y: G.groundY - 8, r: 8, max: 130, life: 1, color: '255,180,90', w: 5 });
    G.rings.push({ x: mi.x, y: G.groundY - 8, r: 4, max: 70, life: 1, color: '255,240,200', w: 10 });
    hurt();
  }

  function win() {
    if (G.state !== 'run') return;
    G.state = 'win';
    G.winT = 0;
    G.boost = false;

    const st = stats();
    const today = dayKey();
    let coins = 8;
    if (st.firstDay !== today) { coins = 25; st.firstDay = today; }
    st.clears = (st.clears | 0) + 1;
    st.played = (st.played | 0) + 1;
    if (!st.best || G.time < st.best) st.best = Math.round(G.time * 10) / 10;
    saveStats(st);

    G.bonus = coins;
    G.result = { win: true, time: G.time, coins: coins, clears: st.clears, best: st.best };

    if (global.SHOP) {
      global.SHOP.wallet.coins += coins;
      global.SHOP.save();
      global.SHOP.paintChip();
    }
    for (let i = 0; i < 3; i++) {
      G.rings.push({
        x: CFG.doorX + 30, y: G.groundY - 40 - i * 16,
        r: 10, max: 120 + i * 30, life: 1, color: '255,224,150', w: 3
      });
    }
  }

  function lose() {
    if (G.state !== 'run') return;
    G.state = 'lose';
    G.loseT = 0;
    G.shake = 1;
    G.boost = false;
    const st = stats();
    st.played = (st.played | 0) + 1;
    saveStats(st);
    G.result = { win: false, time: G.time, coins: 0, clears: st.clears | 0, best: st.best };
  }

  /* ---------------- 步进 ---------------- */
  function update(dt) {
    G.t += dt;
    const M = G.members;
    if (!M.length) return;

    if (G.state === 'run') G.time += dt;

    /* --- 雷达 --- */
    const boosting = (G.state === 'run') && G.boost && !G.over;
    if (G.state === 'run') {
      if (boosting) {
        G.heat = Math.min(1, G.heat + CFG.heatUp * dt);
        if (G.heat >= 1) G.over = true;
      } else {
        G.heat = Math.max(0, G.heat - CFG.heatCool * dt);
        if (G.over && G.heat < 0.28) G.over = false;
      }
    }
    const spin = CFG.spin * (boosting ? CFG.boostMul : 1) * (G.over ? 0.5 : 1);

    for (let i = 0; i < M.length; i++) {
      const m = M[i];
      m.angle = (m.angle + spin * dt) % TAU;
      if (m.found > 0) m.found = Math.max(0, m.found - dt * 1.8);
      if (m.ping > 0) m.ping = Math.max(0, m.ping - dt * 1.6);
      m.blinkT -= dt;
      if (m.blinkT <= 0) { m.blink = 1; m.blinkT = 1.8 + Math.random() * 4.2; }
      if (m.blink > 0) m.blink = Math.max(0, m.blink - dt * 7);
    }

    /* --- 输入 → 速度 --- */
    let dir = 0;
    if (G.state === 'run' && G.stun <= 0) {
      dir = (G.keys.right ? 1 : 0) - (G.keys.left ? 1 : 0);
    }
    if (G.stun > 0) G.stun -= dt;

    for (let i = 0; i < M.length; i++) {
      const m = M[i];
      const target = dir * CFG.speed;
      m.vx += (target - m.vx) * Math.min(1, dt * 12);
      if (Math.abs(m.vx) < 3) m.vx = 0;
    }

    /* --- 队形：头带尾 --- */
    const lead = M[0];
    lead.x = clamp(lead.x + lead.vx * dt, 70, CFG.worldW - 70);
    for (let i = 1; i < M.length; i++) {
      const prev = M[i - 1];
      const m = M[i];
      const tgt = prev.x - G.spacing;
      m.x = lerp(m.x, tgt, Math.min(1, dt * 24));
      m.x = Math.min(m.x, prev.x - 12);
    }

    /* --- 起跳 --- */
    if (G.jumpQ) {
      G.jumpQ = false;
      if (G.state === 'run') {
        let ok = true;
        for (let i = 0; i < M.length; i++) if (!M[i].onGround) ok = false;
        if (ok) {
          for (let i = 0; i < M.length; i++) {
            const m = M[i];
            m.vy = -CFG.jumpV;
            m.onGround = false;
          }
          G.airJump = 0;
          G.shake = Math.max(G.shake, 0.16);
        } else if (G.airJump < 1) {
          /* 空中再按一次：全队补一跳，用来救手抖 */
          G.airJump++;
          for (let i = 0; i < M.length; i++) {
            const m = M[i];
            if (!m.onGround) m.vy = -CFG.jumpV * 0.9;
          }
          G.shake = Math.max(G.shake, 0.14);
        }
      }
    }

    /* --- 重力 --- */
    for (let i = 0; i < M.length; i++) {
      const m = M[i];
      const gy = G.groundY - m.h;
      if (!m.onGround) {
        m.vy += CFG.grav * dt;
        m.y += m.vy * dt;
        if (m.y >= gy) { m.y = gy; m.vy = 0; m.onGround = true; G.airJump = 0; }
      } else {
        m.y = gy;
      }
      if (m.onGround && Math.abs(m.vx) > 12) m.walk += dt * (6 + Math.abs(m.vx) * 0.02);
      if (m.vx > 6) m.facing = 1;
      else if (m.vx < -6) m.facing = -1;
    }

    /* --- 镜头 --- */
    G.camTarget = clamp(M[0].x - G.W * 0.38, 0, Math.max(0, CFG.worldW - G.W));
    G.cam += (G.camTarget - G.cam) * Math.min(1, dt * 5);

    /* --- 后面的补给车 --- */
    const tail = M[M.length - 1];
    G.cartX += ((tail.x - 104) - G.cartX) * Math.min(1, dt * 6);
    G.wheel += (lead.vx * dt) / (22 * G.k);

    if (G.state === 'run') {
      /* --- 雷达探测 --- */
      for (let i = 0; i < M.length; i++) {
        const m = M[i];
        const ox = m.x + m.facing * m.w * 0.16;
        const oy = m.y + m.h * 0.42;
        for (let j = 0; j < G.mines.length; j++) {
          const mi = G.mines[j];
          if (mi.boom) continue;
          const dx = mi.x - ox;
          const dy = (G.groundY - 6) - oy;
          const d2 = dx * dx + dy * dy;
          if (d2 > CFG.radarR * CFG.radarR) continue;
          const diff = Math.abs(normA(Math.atan2(dy, dx) - m.angle));
          if (diff > CFG.sweep) continue;
          if (!mi.seen) {
            mi.seen = true;
            mi.seenAt = G.t;
            m.found = 1;
            G.rings.push({ x: mi.x, y: G.groundY - 6, r: 6, max: 44, life: 1, color: '255,214,102', w: 2.5 });
          }
          mi.ping = 1;
          m.ping = 1;
        }
      }

      /* --- 踩雷（受伤后有一小段无敌，避免一帧内团灭） --- */
      for (let i = 0; i < M.length && G.invuln <= 0; i++) {
        const m = M[i];
        if (!m.onGround) continue;
        for (let j = 0; j < G.mines.length; j++) {
          const mi = G.mines[j];
          if (mi.boom) continue;
          if (Math.abs(m.x - mi.x) < CFG.mineR) { boom(mi, m); break; }
        }
      }

      /* --- 沙暴 --- */
      G.stormX += CFG.stormSpeed * dt;
      if (G.stormX + 18 > M[M.length - 1].x) {
        G.hurtT += dt;
        if (G.hurtT > 1.1) {
          G.hurtT = 0;
          G.shake = Math.max(G.shake, 0.5);
          if (G.invuln <= 0) { G.invuln = 0.9; hurt(); }
        }
      } else {
        G.hurtT = Math.max(0, G.hurtT - dt * 0.7);
      }

      /* --- 到达车厢 --- */
      if (M[0].x >= CFG.doorX) win();
    }

    /* --- 通关：全队走进车厢 --- */
    if (G.state === 'win') {
      G.winT += dt;
      for (let i = 0; i < M.length; i++) {
        const m = M[i];
        if (G.winT < i * 0.14) continue;
        m.vx = 118;
        m.x += 118 * dt;
        m.walk += dt * 18;
        m.facing = 1;
        if (m.x > CFG.doorX + 26) m.alpha = Math.max(0, m.alpha - dt * 1.6);
      }
      if (G.winT > 1.7 && !G.cardShown) showResult();
    }
    if (G.state === 'lose') {
      G.loseT += dt;
      if (G.loseT > 1.1 && !G.cardShown) showResult();
    }

    /* --- 特效 --- */
    for (let i = G.parts.length - 1; i >= 0; i--) {
      const p = G.parts[i];
      p.vy += (p.grav || 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) G.parts.splice(i, 1);
    }
    for (let i = G.rings.length - 1; i >= 0; i--) {
      const r = G.rings[i];
      r.r = lerp(r.r, r.max, Math.min(1, dt * 6));
      r.life -= dt * 1.9;
      if (r.life <= 0) G.rings.splice(i, 1);
    }

    if (G.invuln > 0) G.invuln = Math.max(0, G.invuln - dt);
    G.hurtFlash = Math.max(0, G.hurtFlash - dt * 2.2);
    G.shake = Math.max(0, G.shake - dt * 2.4);

    for (let i = 0; i < G.mines.length; i++) {
      const mi = G.mines[i];
      if (mi.ping > 0) mi.ping = Math.max(0, mi.ping - dt * 1.8);
    }
  }

  /* ---------------- 绘制 ---------------- */
  function drawSky(c) {
    const k = G.k;
    const g = c.createLinearGradient(0, 0, 0, G.groundY + 30);
    g.addColorStop(0, '#241d3a');
    g.addColorStop(0.42, '#4a3b60');
    g.addColorStop(0.72, '#8d5f6a');
    g.addColorStop(1, '#d99a6c');
    c.fillStyle = g;
    c.fillRect(0, 0, G.W, G.groundY + 30);

    /* 星 */
    for (let i = 0; i < G.stars.length; i++) {
      const s = G.stars[i];
      c.globalAlpha = s.a * (0.55 + 0.45 * Math.sin(G.t * s.sp + s.ph));
      c.fillStyle = '#fff6dd';
      c.beginPath();
      c.arc(s.x * G.W, s.y * G.groundY, s.r * k, 0, TAU);
      c.fill();
    }
    c.globalAlpha = 1;

    /* 月亮 */
    const mx = G.W * 0.8, my = G.H * 0.14, mr = 30 * k;
    const mg = c.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 3.6);
    mg.addColorStop(0, 'rgba(255,240,205,.5)');
    mg.addColorStop(1, 'rgba(255,240,205,0)');
    c.fillStyle = mg;
    c.beginPath(); c.arc(mx, my, mr * 3.6, 0, TAU); c.fill();
    c.fillStyle = '#ffefc9';
    c.beginPath(); c.arc(mx, my, mr, 0, TAU); c.fill();
    c.fillStyle = 'rgba(210,182,140,.5)';
    c.beginPath(); c.arc(mx - mr * 0.32, my + mr * 0.22, mr * 0.2, 0, TAU); c.fill();
    c.beginPath(); c.arc(mx + mr * 0.34, my - mr * 0.24, mr * 0.15, 0, TAU); c.fill();
  }

  function drawDunes(c) {
    const k = G.k;
    const groundY = G.groundY;

    /* 远山 */
    const off1 = G.cam * 0.12;
    c.fillStyle = '#413456';
    c.beginPath();
    c.moveTo(-260, groundY);
    for (let x = -260; x <= G.W + 260; x += 50) {
      const wx = (x + off1) / 250;
      const y = groundY - (30 + Math.sin(wx) * 15 + Math.sin(wx * 2.4 + 1.2) * 8) * k;
      c.lineTo(x, y);
    }
    c.lineTo(G.W + 260, groundY);
    c.closePath();
    c.fill();

    /* 近一点的沙丘 */
    const off2 = G.cam * 0.3;
    c.fillStyle = '#332a45';
    c.beginPath();
    c.moveTo(-260, groundY);
    for (let x = -260; x <= G.W + 260; x += 40) {
      const wx = (x + off2) / 170;
      const y = groundY - (16 + Math.sin(wx + 2) * 12 + Math.sin(wx * 1.7) * 6) * k;
      c.lineTo(x, y);
    }
    c.lineTo(G.W + 260, groundY);
    c.closePath();
    c.fill();

    /* 远处的铁网剪影 */
    const off3 = G.cam * 0.42;
    c.strokeStyle = 'rgba(232,214,186,.16)';
    c.lineWidth = 1.6;
    for (let i = 0; i < 9; i++) {
      const px = ((i * 320 - off3) % (G.W + 400)) - 100;
      const py = groundY - 78 * k;
      c.beginPath();
      c.moveTo(px, groundY - 20 * k);
      c.lineTo(px, py);
      c.stroke();
      c.beginPath();
      c.moveTo(px, py + 10 * k);
      c.quadraticCurveTo(px + 60, py + 26 * k, px + 120, py + 6 * k);
      c.stroke();
    }
  }

  function drawGround(c) {
    const k = G.k;
    const y = G.groundY;
    const g = c.createLinearGradient(0, y - 12, 0, G.H);
    g.addColorStop(0, '#7d6650');
    g.addColorStop(0.28, '#5d4a38');
    g.addColorStop(1, '#382b22');
    c.fillStyle = g;
    c.fillRect(G.cam - 260, y - 8, G.W + 520, G.H - y + 260);

    c.strokeStyle = 'rgba(255,214,160,.16)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(G.cam - 260, y - 4);
    c.lineTo(G.cam + G.W + 260, y - 4);
    c.stroke();

    const from = Math.floor((G.cam - 120) / 80);
    const to = Math.floor((G.cam + G.W + 120) / 80);
    for (let i = from; i <= to; i++) {
      const px = i * 80 + n1(i) * 52;
      const py = y + 10 + n1(i * 3.7) * Math.max(20, G.H - y - 26);
      const s = 1.5 + n1(i * 9.1) * 3.2;
      c.fillStyle = 'rgba(255,228,196,.12)';
      c.beginPath();
      c.ellipse(px, py, s * 1.7, s, 0, 0, TAU);
      c.fill();
    }
  }

  function drawStartZone(c) {
    const k = G.k;
    const y = G.groundY;

    /* 地面警戒斜条 */
    c.save();
    c.beginPath();
    c.rect(150, y, 330, 12);
    c.clip();
    for (let i = -40; i < 420; i += 32) {
      c.fillStyle = (Math.floor(i / 32) % 2) ? '#f2c14e' : '#2f2620';
      c.save();
      c.translate(150 + i, y);
      c.rotate(-0.55);
      c.fillRect(-16, -12, 22, 40);
      c.restore();
    }
    c.restore();

    /* 木牌 */
    c.save();
    c.translate(250, y - 96 * k);
    c.rotate(-0.06);
    c.fillStyle = '#6b4f37';
    c.fillRect(-6 * k, 0, 6 * k, 96 * k);
    c.fillRect(66 * k, 0, 6 * k, 96 * k);
    c.fillStyle = '#d9b382';
    c.strokeStyle = '#3d2b20';
    c.lineWidth = 3;
    AV.rr(c, -34 * k, -44 * k, 108 * k, 50 * k, 6);
    c.fill();
    c.stroke();
    c.fillStyle = '#7a2b22';
    c.font = '900 ' + Math.round(20 * k) + 'px -apple-system, "PingFang SC", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('雷 区', 20 * k, -26 * k);
    c.fillStyle = '#5c4a38';
    c.font = '800 ' + Math.round(9 * k) + 'px -apple-system, sans-serif';
    c.fillText('MINE FIELD', 20 * k, -10 * k);
    c.restore();
  }

  /* 起跳区提示：扫出来的雷串前面，画出「站进这里再跳」的虚线框 */
  function drawGuides(c) {
    const k = G.k;
    const y = G.groundY;
    const span = G.spacing * 3;
    const dist = 0.9 * CFG.speed * (2 * CFG.jumpV / CFG.grav);
    const lead = G.members.length ? G.members[0].x : 0;

    const list = G.mines.filter(function (mi) { return !mi.boom; })
      .slice().sort(function (a, b) { return a.x - b.x; });

    function flush(cl) {
      if (!cl) return;
      for (let i = 0; i < cl.list.length; i++) {
        if (!cl.list[i].seen) return;         /* 没扫全就先不提示 */
      }
      const need = (cl.end - cl.start) + span + CFG.mineR * 2;
      const slack = Math.max(10, dist - need);
      const b = cl.start - CFG.mineR - 2;
      const a = b - slack;
      if (b < lead - 160 || a > lead + 620) return;

      const inZone = lead >= a - 4 && lead <= b + 4;
      const w = Math.max(16, b - a);

      c.save();
      c.fillStyle = inZone ? 'rgba(255,214,102,.46)' : 'rgba(143,225,209,.26)';
      c.fillRect(a, y - 3, w, 7);
      c.strokeStyle = inZone ? 'rgba(255,232,160,.95)' : 'rgba(160,240,220,.8)';
      c.lineWidth = 1.6;
      c.strokeRect(a, y - 3, w, 7);

      /* 起跳弧线，告诉玩家大概能飞多远 */
      c.setLineDash([6, 7]);
      c.strokeStyle = inZone ? 'rgba(255,222,130,.34)' : 'rgba(255,255,255,.2)';
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(b, y - 3);
      c.quadraticCurveTo(b + dist * 0.5, y - 105 * k, b + dist, y - 3);
      c.stroke();
      c.restore();

      if (inZone) {
        c.save();
        c.fillStyle = 'rgba(255,226,150,.9)';
        c.font = '900 ' + Math.round(11 * k) + 'px -apple-system, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'bottom';
        c.fillText('现在跳', a + w / 2, y - 10 * k);
        c.restore();
      }
    }

    let cl = null;
    for (let i = 0; i < list.length; i++) {
      const mi = list[i];
      if (!cl) { cl = { start: mi.x, end: mi.x, list: [mi] }; continue; }
      if (mi.x - cl.end > 44) {
        flush(cl);
        cl = { start: mi.x, end: mi.x, list: [mi] };
      } else {
        cl.end = mi.x;
        cl.list.push(mi);
      }
    }
    flush(cl);
  }

  function drawMines(c) {
    const k = G.k;
    const y = G.groundY;
    for (let i = 0; i < G.mines.length; i++) {
      const mi = G.mines[i];
      if (mi.boom || !mi.seen) continue;
      const x = mi.x;
      const pulse = 0.55 + 0.45 * Math.sin(G.t * 6.5 + i * 0.9);

      /* 危险圈 */
      c.save();
      c.strokeStyle = 'rgba(255,92,92,' + (0.18 + 0.22 * pulse) + ')';
      c.setLineDash([5 * k, 5 * k]);
      c.lineWidth = 1.5;
      c.beginPath();
      c.ellipse(x, y + 2, CFG.mineR + 9, 5.5 * k, 0, 0, TAU);
      c.stroke();
      c.restore();

      /* 一点红光晕，远远也能注意到 */
      const gl = c.createRadialGradient(x, y - 6 * k, 1, x, y - 6 * k, 36 * k);
      gl.addColorStop(0, 'rgba(255,116,104,.32)');
      gl.addColorStop(1, 'rgba(255,116,104,0)');
      c.fillStyle = gl;
      c.beginPath();
      c.arc(x, y - 6 * k, 36 * k, 0, TAU);
      c.fill();

      /* 半埋的雷壳 */
      c.fillStyle = '#43494f';
      c.beginPath();
      c.ellipse(x, y - 1, 10.5 * k, 7 * k, 0, Math.PI, 0);
      c.fill();
      c.strokeStyle = '#20242a';
      c.lineWidth = 1.6;
      c.stroke();

      /* 引信与指示灯 */
      c.strokeStyle = '#767f89';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x, y - 8 * k);
      c.lineTo(x, y - 15 * k);
      c.stroke();
      c.fillStyle = 'rgba(255,84,84,' + (0.4 + 0.6 * pulse) + ')';
      c.beginPath();
      c.arc(x, y - 16 * k, 2.8 * k, 0, TAU);
      c.fill();

      /* 刚扫到时的光圈 */
      if (mi.ping > 0) {
        c.save();
        c.globalAlpha = mi.ping * 0.8;
        c.strokeStyle = '#ffd666';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(x, y - 10 * k, (10 + (1 - mi.ping) * 26) * k, 0, TAU);
        c.stroke();
        c.restore();
      }

      /* 小红旗，标记「已探明」 */
      c.strokeStyle = '#efe6d6';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x + 15 * k, y - 2);
      c.lineTo(x + 15 * k, y - 34 * k);
      c.stroke();
      c.fillStyle = 'rgba(232,84,74,.95)';
      c.beginPath();
      c.moveTo(x + 15 * k, y - 34 * k);
      c.lineTo(x + 31 * k, y - 28 * k);
      c.lineTo(x + 15 * k, y - 22 * k);
      c.closePath();
      c.fill();
      c.strokeStyle = 'rgba(120,30,26,.6)';
      c.lineWidth = 1.2;
      c.stroke();
    }
  }

  function drawWagon(c) {
    const k = G.k;
    const y = G.groundY;
    const x0 = CFG.doorX;
    const x1 = CFG.worldW - 16;
    const h = 148 * k;
    const topY = y - h;

    /* 车身 */
    c.fillStyle = '#4b5563';
    AV.rr(c, x0, topY, x1 - x0, h, 10 * k);
    c.fill();
    c.strokeStyle = '#20262e';
    c.lineWidth = 3;
    c.stroke();

    /* 车顶 */
    c.fillStyle = '#5a6472';
    AV.rr(c, x0 - 8 * k, topY - 13 * k, x1 - x0 + 16 * k, 18 * k, 7 * k);
    c.fill();
    c.strokeStyle = '#20262e';
    c.lineWidth = 3;
    c.stroke();

    /* 铆钉 */
    c.fillStyle = 'rgba(220,228,236,.35)';
    for (let i = 0; i < 7; i++) {
      const rx = x0 + 26 * k + i * ((x1 - x0 - 50 * k) / 7);
      c.beginPath(); c.arc(rx, topY + 22 * k, 2.2 * k, 0, TAU); c.fill();
      c.beginPath(); c.arc(rx, topY + h - 24 * k, 2.2 * k, 0, TAU); c.fill();
    }

    /* 门（左侧，暖光） */
    const dw = 54 * k, dh = h * 0.62;
    const dg = c.createLinearGradient(x0 + 6 * k, 0, x0 + 6 * k + dw, 0);
    dg.addColorStop(0, '#ffe0a3');
    dg.addColorStop(1, '#f0b061');
    c.fillStyle = dg;
    c.fillRect(x0 + 7 * k, y - dh, dw, dh);

    /* 门里的灯光撒到地面 */
    const lg = c.createRadialGradient(x0 + 30 * k, y - dh * 0.55, 4, x0 + 30 * k, y - dh * 0.55, 130 * k);
    lg.addColorStop(0, 'rgba(255,214,140,.42)');
    lg.addColorStop(1, 'rgba(255,214,140,0)');
    c.fillStyle = lg;
    c.beginPath();
    c.arc(x0 + 30 * k, y - dh * 0.55, 130 * k, 0, TAU);
    c.fill();

    /* 门框 */
    c.strokeStyle = '#20262e';
    c.lineWidth = 4;
    c.strokeRect(x0 + 7 * k, y - dh, dw, dh);

    /* 门口踏板 */
    c.fillStyle = '#6b7280';
    c.fillRect(x0 - 18 * k, y - 8 * k, 34 * k, 8 * k);
    c.strokeStyle = '#20262e';
    c.lineWidth = 2.4;
    c.strokeRect(x0 - 18 * k, y - 8 * k, 34 * k, 8 * k);

    /* 车轮 */
    for (let i = 0; i < 3; i++) {
      const wx = x0 + 76 * k + i * ((x1 - x0 - 110 * k) / 3);
      c.fillStyle = '#26262e';
      c.beginPath(); c.arc(wx, y - 3 * k, 16 * k, 0, TAU); c.fill();
      c.strokeStyle = '#14161a'; c.lineWidth = 2; c.stroke();
      c.fillStyle = '#8b95a1';
      c.beginPath(); c.arc(wx, y - 3 * k, 6 * k, 0, TAU); c.fill();
    }

    /* 车头灯 */
    const lampX = x1 - 46 * k, lampY = topY + 30 * k;
    const lg2 = c.createRadialGradient(lampX, lampY, 2, lampX, lampY, 70 * k);
    lg2.addColorStop(0, 'rgba(255,236,170,.85)');
    lg2.addColorStop(1, 'rgba(255,236,170,0)');
    c.fillStyle = lg2;
    c.beginPath(); c.arc(lampX, lampY, 70 * k, 0, TAU); c.fill();
    c.fillStyle = '#ffe9a8';
    c.beginPath(); c.arc(lampX, lampY, 7 * k, 0, TAU); c.fill();

    /* 车上小字 */
    c.fillStyle = 'rgba(232,238,245,.55)';
    c.font = '900 ' + Math.round(12 * k) + 'px -apple-system, sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText('救援列车 · 03', x0 + 84 * k, topY + 44 * k);
  }

  function drawCart(c) {
    const k = G.k;
    const y = G.groundY;
    const cx = G.cartX;
    const bw = 104 * k, bh = 34 * k;
    const topY = y - 34 * k;

    /* 车斗 */
    c.fillStyle = '#6d5946';
    AV.rr(c, cx - bw / 2, topY, bw, bh, 6 * k);
    c.fill();
    c.strokeStyle = '#2b211a';
    c.lineWidth = 2.6;
    c.stroke();

    /* 木纹 */
    c.strokeStyle = 'rgba(43,33,26,.35)';
    c.lineWidth = 1.4;
    for (let i = 1; i < 4; i++) {
      c.beginPath();
      c.moveTo(cx - bw / 2 + 4 * k, topY + (bh / 4) * i);
      c.lineTo(cx + bw / 2 - 4 * k, topY + (bh / 4) * i);
      c.stroke();
    }

    /* 货箱 */
    c.fillStyle = '#95785a';
    AV.rr(c, cx - 30 * k, topY - 26 * k, 34 * k, 26 * k, 4 * k);
    c.fill();
    c.strokeStyle = '#3a2c20';
    c.lineWidth = 2;
    c.stroke();
    c.fillStyle = '#b08a63';
    AV.rr(c, cx + 8 * k, topY - 20 * k, 24 * k, 20 * k, 4 * k);
    c.fill();
    c.stroke();

    /* 轮子（随走随转） */
    for (let i = -1; i <= 1; i += 2) {
      const wx = cx + i * 32 * k;
      c.save();
      c.translate(wx, y - 4 * k);
      c.rotate(G.wheel);
      c.fillStyle = '#2a2a31';
      c.beginPath(); c.arc(0, 0, 12 * k, 0, TAU); c.fill();
      c.strokeStyle = '#14161a'; c.lineWidth = 2; c.stroke();
      c.strokeStyle = '#7b8794'; c.lineWidth = 2;
      for (let s = 0; s < 4; s++) {
        const a = s * Math.PI / 2;
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(Math.cos(a) * 9 * k, Math.sin(a) * 9 * k);
        c.stroke();
      }
      c.restore();
    }

    /* 一盏小灯 */
    const lx = cx + bw / 2 - 8 * k, ly = topY - 30 * k;
    c.strokeStyle = '#3a2c20';
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(lx, topY - 4 * k); c.lineTo(lx, ly); c.stroke();
    const lg = c.createRadialGradient(lx, ly, 1, lx, ly, 46 * k);
    lg.addColorStop(0, 'rgba(255,222,150,.7)');
    lg.addColorStop(1, 'rgba(255,222,150,0)');
    c.fillStyle = lg;
    c.beginPath(); c.arc(lx, ly, 46 * k, 0, TAU); c.fill();
    c.fillStyle = '#ffe3a3';
    c.beginPath(); c.arc(lx, ly, 4.5 * k, 0, TAU); c.fill();
  }

  function drawRadars(c) {
    const k = G.k;
    for (let i = 0; i < G.members.length; i++) {
      const m = G.members[i];
      if (m.alpha <= 0.02) continue;
      const ox = m.x + m.facing * m.w * 0.16;
      const oy = m.y + m.h * 0.42;
      const R = CFG.radarR;
      const col = m.you ? '150,234,214' : '152,196,255';
      const a0 = m.angle - CFG.sweep;
      const a1 = m.angle + CFG.sweep;

      /* 扫描扇形 */
      const g = c.createRadialGradient(ox, oy, R * 0.12, ox, oy, R);
      g.addColorStop(0, 'rgba(' + col + ',.26)');
      g.addColorStop(0.7, 'rgba(' + col + ',.10)');
      g.addColorStop(1, 'rgba(' + col + ',0)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(ox, oy);
      c.arc(ox, oy, R, a0, a1);
      c.closePath();
      c.fill();

      /* 外圈只有自己那台画出来，免得画面太吵 */
      if (m.you) {
        c.strokeStyle = 'rgba(' + col + ',.14)';
        c.lineWidth = 1.2;
        c.beginPath();
        c.arc(ox, oy, R, 0, TAU);
        c.stroke();
      }

      /* 扫描线 */
      c.strokeStyle = 'rgba(' + col + ',.5)';
      c.lineWidth = 1.8;
      c.beginPath();
      c.moveTo(ox, oy);
      c.lineTo(ox + Math.cos(m.angle) * R, oy + Math.sin(m.angle) * R);
      c.stroke();
    }
  }

  function chain(c, x1, y1, x2, y2) {
    const k = G.k;
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const sag = Math.min(13, len * 0.13) * k;
    const ang = Math.atan2(dy, dx);

    c.save();
    c.strokeStyle = 'rgba(214,222,232,.95)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(x1, y1);
    c.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 + sag, x2, y2);
    c.stroke();

    for (let i = 0; i < 5; i++) {
      const t = (i + 0.5) / 5;
      const px = lerp(x1, x2, t);
      const py = lerp(y1, y2, t) + Math.sin(t * Math.PI) * sag;
      c.save();
      c.translate(px, py);
      c.rotate(ang + (i % 2 ? Math.PI / 2 : 0));
      c.fillStyle = i % 2 ? '#8b95a1' : '#dfe6ee';
      c.beginPath();
      c.ellipse(0, 0, 5.4 * k, 3.4 * k, 0, 0, TAU);
      c.fill();
      c.strokeStyle = '#3a3f47';
      c.lineWidth = 1.2;
      c.stroke();
      c.restore();
    }
    c.restore();
  }

  function drawChains(c) {
    const M = G.members;
    for (let i = 1; i < M.length; i++) {
      const a = M[i - 1], b = M[i];
      if (a.alpha <= 0.05) continue;
      chain(c, a.x, a.y + a.h * 0.62, b.x, b.y + b.h * 0.62);
    }
    const t = M[M.length - 1];
    chain(c, t.x, t.y + t.h * 0.62, G.cartX + 44 * G.k, G.groundY - 40 * G.k);
  }

  function drawMembers(c) {
    const k = G.k;
    const M = G.members;
    for (let i = 0; i < M.length; i++) {
      const m = M[i];
      if (m.alpha <= 0.01) continue;
      c.save();
      c.globalAlpha = m.alpha;

      /* 自己脚下的小光圈 */
      if (m.you && m.alpha > 0.5) {
        c.save();
        c.globalAlpha = 0.45 + Math.sin(G.t * 3) * 0.1;
        c.strokeStyle = '#8fe1d1';
        c.lineWidth = 2;
        c.beginPath();
        c.ellipse(m.x + m.w / 2, m.y + m.h + 2, m.w * 0.5, 7 * k, 0, 0, TAU);
        c.stroke();
        c.restore();
      }

      /* 空中的影子，方便判断高度 */
      const airH = (G.groundY - (m.y + m.h));
      if (airH > 6) {
        c.save();
        c.globalAlpha = Math.max(0.06, 0.22 - airH / 900) * m.alpha;
        c.fillStyle = '#241c14';
        c.beginPath();
        c.ellipse(m.x + m.w / 2, G.groundY + 2, m.w * 0.48, 5 * k, 0, 0, TAU);
        c.fill();
        c.restore();
      }

      AV.draw(c, {
        x: m.x, y: m.y, w: m.w, h: m.h,
        look: m.look, facing: m.facing,
        vx: m.vx, vy: m.vy, onGround: m.onGround,
        walk: m.walk, blink: m.blink
      });

      /* 肩上的雷达 */
      const sx = m.x + m.facing * m.w * 0.16;
      const sy = m.y + m.h * 0.42;
      c.save();
      c.translate(sx, sy);
      c.rotate(m.angle);
      c.strokeStyle = '#3b3f48';
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(-7 * k, 0);
      c.lineTo(0, 0);
      c.stroke();
      c.fillStyle = '#d3dae2';
      c.beginPath();
      c.arc(0, 0, 9 * k, -0.82, 0.82);
      c.closePath();
      c.fill();
      c.strokeStyle = '#4a5058';
      c.lineWidth = 1.8;
      c.stroke();
      c.restore();

      /* 指示灯 */
      const ledOn = 0.35 + 0.65 * Math.max(m.ping, m.found);
      c.fillStyle = 'rgba(255,86,86,' + ledOn + ')';
      c.beginPath();
      c.arc(sx, sy - 3 * k, 2.6 * k, 0, TAU);
      c.fill();
      if (m.found > 0) {
        c.fillStyle = 'rgba(255,214,102,' + (m.found * 0.55) + ')';
        c.beginPath();
        c.arc(sx, sy, 12 * k * (1 + (1 - m.found)), 0, TAU);
        c.fill();
      }

      /* 只有「你」有名字牌，不然四个名字会挤成一团 */
      if (m.you) {
        AV.nameTag(c, '你', m.x + m.w / 2, m.y - 2, 'rgba(54,160,140,.92)');
      }
      c.restore();
    }
  }

  function drawParts(c) {
    const k = G.k;
    for (let i = 0; i < G.parts.length; i++) {
      const p = G.parts[i];
      c.globalAlpha = Math.max(0, Math.min(1, p.life * 1.6));
      c.fillStyle = p.color;
      c.beginPath();
      c.arc(p.x, p.y, p.size * k, 0, TAU);
      c.fill();
    }
    c.globalAlpha = 1;

    for (let i = 0; i < G.rings.length; i++) {
      const r = G.rings[i];
      c.globalAlpha = Math.max(0, r.life) * 0.8;
      c.strokeStyle = 'rgba(' + r.color + ',1)';
      c.lineWidth = (r.w || 2) * k;
      c.beginPath();
      c.arc(r.x, r.y, r.r, 0, TAU);
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  function drawStorm(c) {
    const k = G.k;
    const sx = G.stormX;
    if (sx < G.cam - 340) return;

    const left = G.cam - 360;
    const right = sx + 26;
    if (right <= left) return;

    /* 尘墙主体 */
    const g = c.createLinearGradient(left, 0, right, 0);
    g.addColorStop(0, 'rgba(64,47,35,.99)');
    g.addColorStop(0.5, 'rgba(122,95,68,.96)');
    g.addColorStop(0.84, 'rgba(178,147,112,.78)');
    g.addColorStop(1, 'rgba(214,186,150,.16)');
    c.fillStyle = g;
    c.fillRect(left, 0, right - left, G.H);

    /* 细尘粒 */
    for (let i = 0; i < 80; i++) {
      const t = ((i * 0.137) + G.t * (0.18 + (i % 5) * 0.06)) % 1;
      const px = right - t * 250;
      const py = ((i * 0.371) % 1) * G.H;
      const r = (1.1 + (i % 4) * 1.2) * k;
      c.fillStyle = 'rgba(238,216,184,' + (0.1 + (i % 3) * 0.07) + ')';
      c.beginPath();
      c.arc(px + Math.sin(G.t * 2 + i) * 5, py, r, 0, TAU);
      c.fill();
    }

    /* 大团翻卷 */
    for (let i = 0; i < 14; i++) {
      const t = ((i * 0.31) + G.t * 0.32) % 1;
      const px = right - t * 200;
      const py = G.groundY - 40 - ((i * 61) % Math.max(40, G.groundY - 90));
      const rad = (16 + (i % 5) * 7) * k;
      c.fillStyle = 'rgba(146,116,86,' + (0.1 + t * 0.16) + ')';
      c.beginPath();
      c.arc(px + Math.sin(G.t * 1.4 + i) * 14, py, rad, 0, TAU);
      c.fill();
    }

    /* 前沿翻卷的边 */
    c.strokeStyle = 'rgba(255,232,198,.5)';
    c.lineWidth = 3;
    c.beginPath();
    for (let yy = -10; yy <= G.H + 10; yy += 18) {
      const wob = Math.sin(yy * 0.045 + G.t * 2.4) * 10 + Math.sin(yy * 0.011 - G.t * 1.1) * 9;
      if (yy <= -10) c.moveTo(right + wob, yy);
      else c.lineTo(right + wob, yy);
    }
    c.stroke();

    /* 地上的尘卷 */
    c.fillStyle = 'rgba(198,166,128,.4)';
    for (let i = 0; i < 10; i++) {
      const t = (i * 0.13 + G.t * 0.9) % 1;
      c.beginPath();
      c.ellipse(right - t * 190, G.groundY + 4 + (i % 3) * 10, 28 * k, 8 * k, 0, 0, TAU);
      c.fill();
    }
  }

  function drawScreen(c) {
    if (G.hurtFlash > 0.01) {
      c.fillStyle = 'rgba(222,64,64,' + (G.hurtFlash * 0.3) + ')';
      c.fillRect(0, 0, G.W, G.H);
    }
    /* 沙暴逼近时的暖色压迫感 */
    if (G.state === 'run') {
      const near = clamp(1 - (G.members[G.members.length - 1].x - G.stormX) / 300, 0, 1);
      if (near > 0) {
        const g = c.createLinearGradient(0, 0, G.W * 0.5, 0);
        g.addColorStop(0, 'rgba(180,120,70,' + (0.3 * near) + ')');
        g.addColorStop(1, 'rgba(180,120,70,0)');
        c.fillStyle = g;
        c.fillRect(0, 0, G.W, G.H);
      }
    }
    const vg = c.createRadialGradient(G.W / 2, G.H * 0.55, Math.min(G.W, G.H) * 0.34,
      G.W / 2, G.H * 0.55, Math.max(G.W, G.H) * 0.8);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(10,6,18,.5)');
    c.fillStyle = vg;
    c.fillRect(0, 0, G.W, G.H);
  }

  function render() {
    const c = G.ctx;
    if (!c) return;
    c.setTransform(G.DPR, 0, 0, G.DPR, 0, 0);
    c.clearRect(0, 0, G.W, G.H);

    drawSky(c);
    drawDunes(c);

    const sh = G.shake;
    const ox = -G.cam + (sh > 0 ? (Math.random() - 0.5) * 18 * sh : 0);
    const oy = sh > 0 ? (Math.random() - 0.5) * 12 * sh : 0;

    c.save();
    c.translate(ox, oy);
    drawGround(c);
    drawStartZone(c);
    drawGuides(c);
    drawMines(c);
    drawWagon(c);
    drawCart(c);
    drawRadars(c);
    drawChains(c);
    drawMembers(c);
    drawParts(c);
    drawStorm(c);
    c.restore();

    drawScreen(c);
  }

  /* ---------------- HUD ---------------- */
  let hudAt = 0;
  function paintHUD() {
    const now = performance.now();
    if (now - hudAt < 90) return;
    hudAt = now;

    const hearts = $('#raidHearts');
    if (hearts) {
      let s = '';
      for (let i = 0; i < CFG.hearts; i++) {
        s += '<i class="' + (i < G.hearts ? 'on' : 'off') + '">♥</i>';
      }
      hearts.innerHTML = s;
    }

    const tm = $('#raidTime');
    if (tm) tm.textContent = clock(G.time);

    const bar = $('#raidBar');
    if (bar) {
      const p = clamp((G.members[0].x - CFG.startX) / (CFG.doorX - CFG.startX), 0, 1);
      bar.style.width = (p * 100).toFixed(1) + '%';
    }
    const sm = $('#raidStormMark');
    if (sm) {
      const p = clamp((G.stormX - CFG.startX) / (CFG.doorX - CFG.startX), -0.02, 1);
      sm.style.left = (p * 100).toFixed(1) + '%';
    }
    const hf = $('#raidHeatFill');
    if (hf) {
      hf.style.width = (G.heat * 100).toFixed(1) + '%';
      hf.classList.toggle('over', G.over);
    }
    const heatWrap = $('#raidHeat');
    if (heatWrap) {
      heatWrap.classList.toggle('scanning', G.boost && !G.over && G.state === 'run');
      heatWrap.classList.toggle('overheat', G.over);
    }
  }

  /* ---------------- 卡片 ---------------- */
  function showCard(html) {
    const el = $('#raidCard');
    if (!el) return;
    el.innerHTML = '<div class="card raid-card-in">' + html + '</div>';
    el.classList.remove('hidden');
  }

  function hideCard() {
    const el = $('#raidCard');
    if (el) el.classList.add('hidden');
  }

  function showStart() {
    const st = stats();
    showCard(
      '<div class="brand">' +
      '<div class="brand-badge">团队闯关 · 今日雷区</div>' +
      '<h1>雷区小队</h1>' +
      '<p class="brand-sub">四个人被一条铁链拴着，身后还拖着一节补给车厢。<br>' +
      '每人肩上的雷达转得很慢——扫过去的地方，地雷才会亮出来。</p>' +
      '</div>' +
      '<div class="raid-rules">' +
      '<p><b>A / D</b> 带队前进后退</p>' +
      '<p><b>空格</b> 全队一起跳，空中还能补一跳；站进绿色虚线框再跳最稳</p>' +
      '<p><b>按住 E</b> 雷达加速扫描，会过热</p>' +
      '<p><b>目标</b> 走过雷区，全队爬上尽头的装甲车厢；左后方还有沙暴在追</p>' +
      '</div>' +
      '<button class="btn btn-primary btn-block" id="raidGo">出发</button>' +
      '<p class="tiny">今日已通关 ' + (st.clears | 0) + ' 次' +
      (st.best ? ' · 最快 ' + st.best.toFixed(1) + ' 秒' : '') +
      '<br>每天第一次通关 +25 🪙，之后 +8 🪙（直接进商城钱包）</p>' +
      '<div class="editor-actions" style="margin-top:10px">' +
      '<button class="btn" id="raidBack">先回广场</button></div>'
    );
    const go = $('#raidGo');
    if (go) go.addEventListener('click', startRun);
    const back = $('#raidBack');
    if (back) back.addEventListener('click', close);
  }

  function showResult() {
    G.cardShown = true;
    const r = G.result || { win: false, time: G.time, coins: 0, clears: 0, best: 0 };
    const st = stats();
    if (r.win) {
      showCard(
        '<div class="brand">' +
        '<div class="brand-badge">通关</div>' +
        '<h1>全员上车</h1>' +
        '<p class="brand-sub">铁链哗啦一响，最后一个人也爬了上来。<br>车门关上，沙暴扑在车尾上。</p>' +
        '</div>' +
        '<div class="raid-stats">' +
        '<div><span>用时</span><b>' + r.time.toFixed(1) + 's</b></div>' +
        '<div><span>剩下体力</span><b>' + G.hearts + ' / ' + CFG.hearts + '</b></div>' +
        '<div><span>金币</span><b class="gold">+' + r.coins + ' 🪙</b></div>' +
        '</div>' +
        '<p class="tiny">今日第 ' + r.clears + ' 次通关 · 最快 ' + (st.best || r.time).toFixed(1) + ' 秒</p>' +
        '<button class="btn btn-primary btn-block" id="raidAgain">再走一遍</button>' +
        '<div class="editor-actions" style="margin-top:10px">' +
        '<button class="btn" id="raidBack2">回广场</button>' +
        '<button class="btn" id="raidShop">去商城</button></div>'
      );
    } else {
      showCard(
        '<div class="brand">' +
        '<div class="brand-badge">失败</div>' +
        '<h1>被抬回来了</h1>' +
        '<p class="brand-sub">雷区一点没变，它每天都长这样。<br>记住刚才扫出来的位置，下次绕开。</p>' +
        '</div>' +
        '<div class="raid-stats">' +
        '<div><span>坚持</span><b>' + r.time.toFixed(1) + 's</b></div>' +
        '<div><span>今日通关</span><b>' + (r.clears | 0) + ' 次</b></div>' +
        '<div><span>最快</span><b>' + (st.best ? st.best.toFixed(1) + 's' : '—') + '</b></div>' +
        '</div>' +
        '<button class="btn btn-primary btn-block" id="raidAgain">再来一次</button>' +
        '<div class="editor-actions" style="margin-top:10px">' +
        '<button class="btn" id="raidBack2">回广场</button></div>'
      );
    }

    const again = $('#raidAgain');
    if (again) {
      again.addEventListener('click', function () {
        hideCard();
        resetRun();
        G.state = 'run';
      });
    }
    const back = $('#raidBack2');
    if (back) back.addEventListener('click', close);
    const shop = $('#raidShop');
    if (shop) {
      shop.addEventListener('click', function () {
        close();
        if (global.SHOP) global.SHOP.open();
      });
    }
  }

  /* ---------------- 键盘 / 触屏 ---------------- */
  function onKeyDown(e) {
    if (!G.open) return;
    const k = e.key.toLowerCase();
    if (k === 'a' || k === 'arrowleft') {
      G.keys.left = true; e.preventDefault();
    } else if (k === 'd' || k === 'arrowright') {
      G.keys.right = true; e.preventDefault();
    } else if (k === ' ' || k === 'spacebar' || k === 'w' || k === 'arrowup') {
      e.preventDefault();
      if (!e.repeat) G.jumpQ = true;
    } else if (k === 'e') {
      e.preventDefault();
      G.boost = true;
    } else if (k === 'escape') {
      if (G.cardShown) close();
    }
  }
  function onKeyUp(e) {
    if (!G.open) return;
    const k = e.key.toLowerCase();
    if (k === 'a' || k === 'arrowleft') G.keys.left = false;
    if (k === 'd' || k === 'arrowright') G.keys.right = false;
    if (k === 'e') G.boost = false;
  }
  function onBlur() {
    G.keys.left = G.keys.right = false;
    G.boost = false;
  }

  let padBound = false;
  function bindPad() {
    if (padBound) return;
    padBound = true;
    const pad = $('#raidPad');
    if (!pad) return;
    pad.querySelectorAll('button').forEach(function (btn) {
      const key = btn.dataset.k;
      const down = function (ev) {
        ev.preventDefault();
        btn.classList.add('down');
        if (key === 'jump') G.jumpQ = true;
        else if (key === 'scan') G.boost = true;
        else G.keys[key] = true;
      };
      const up = function () {
        btn.classList.remove('down');
        if (key === 'scan') G.boost = false;
        else if (key !== 'jump') G.keys[key] = false;
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
      btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    });
  }

  function bindKeys() {
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', onResizeSoon);
    bindPad();
  }
  function unbindKeys() {
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('resize', resize);
    window.removeEventListener('orientationchange', onResizeSoon);
  }
  function onResizeSoon() { setTimeout(resize, 220); }

  /* ---------------- 主循环 ---------------- */
  function loop(ts) {
    if (!G.open) return;
    if (!G.last) G.last = ts;
    let dt = (ts - G.last) / 1000;
    G.last = ts;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0) dt = 0;
    update(dt);
    render();
    paintHUD();
    G.raf = requestAnimationFrame(loop);
  }

  /* ---------------- 开关 ---------------- */
  function open() {
    if (G.open) return;
    if (!global.App || !global.App.me) return;
    const root = $('#raid');
    if (!root) return;

    G.open = true;
    root.classList.remove('hidden');
    resize();
    setup();
    showStart();
    bindKeys();
    const exit = $('#raidExit');
    if (exit) exit.onclick = close;
    G.last = 0;
    G.raf = requestAnimationFrame(loop);
  }

  function close() {
    if (!G.open) return;
    G.open = false;
    cancelAnimationFrame(G.raf);
    const root = $('#raid');
    if (root) root.classList.add('hidden');
    hideCard();
    unbindKeys();
    G.keys.left = G.keys.right = false;
    G.boost = false;
    G.state = 'idle';
  }

  function startRun() {
    hideCard();
    resetRun();
    G.state = 'run';
  }

  global.MINE = {
    open: open,
    close: close,
    isOpen: function () { return G.open; },
    start: startRun,
    _state: G
  };
})(window);
