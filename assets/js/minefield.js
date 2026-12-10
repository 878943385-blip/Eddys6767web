/* ============================================================
   团队闯关：《机械狂欢》(Machine Party) 风格的俯视角「雷区」

   · 俯视角，2~4 人各自在废墟走廊里自由移动（不是铁链）
   · 每人一台探雷器：必须站住不动，探雷圈才会展开，圈内的雷变成红点
   · 队友探出来的雷对所有人可见（所以「让队友先探」是最优解）
   · 踩雷先炸掉下半身 → 残躯爬行；再炸一次就被抬走
   · 队尾有带刺滚筒一直往前压，磨蹭就会被碾
   · 三段走廊，走到出口算通关；先到的名次更高
   ============================================================ */
(function (global) {
  'use strict';

  const $ = function (s) { return document.querySelector(s); };
  const TAU = Math.PI * 2;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function hash32(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function dayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  function fmtTime(t) {
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  const LS_STATS = 'sq6767.raid';
  function stats() {
    try {
      const raw = localStorage.getItem(LS_STATS);
      return raw ? JSON.parse(raw) : { firstDay: '', clears: 0, best: 0, played: 0 };
    } catch (e) {
      return { firstDay: '', clears: 0, best: 0, played: 0 };
    }
  }
  function saveStats(st) {
    try { localStorage.setItem(LS_STATS, JSON.stringify(st)); } catch (e) {}
  }

  /* ---------------- 参数 ---------------- */
  const CFG = {
    worldW: 520,          /* 走廊宽度（世界坐标） */
    wall: 30,             /* 两侧墙厚 */
    segLen: 1150,         /* 单段长度 */
    segs: 3,              /* 三段 */
    radius: 13,           /* 人物碰撞半径 */
    walk: 142,            /* 前进速度 */
    strafe: 116,          /* 横移速度 */
    back: 118,            /* 后退速度 */
    crawlMul: 0.44,       /* 残躯爬行速度倍率 */
    detectR: 68,          /* 站定时探雷圈半径 */
    detectMove: 34,       /* 移动时探雷圈半径 */
    charge: 0.32,         /* 站定多久探雷圈完全展开 */
    mineR: 12,            /* 地雷半径 */
    mineGap: 86,          /* 地雷之间最小间距（保证有缝能过） */
    minesPerSeg: 34,      /* 每段地雷数 */
    harvStart: 500,       /* 滚筒初始落后距离 */
    shoveR: 58,           /* 推人范围 */
    shoveCd: 0.8          /* 推人冷却 */
  };
  const TOTAL = CFG.segLen * CFG.segs;

  /* ---------------- 状态 ---------------- */
  const G = {
    open: false, W: 0, H: 0, s: 1, dpr: 1, viewH: 600, offX: 0, camY: -600,
    ctx: null, t: 0, time: 0, state: 'idle',
    keys: { up: false, down: false, left: false, right: false },
    me: null, mates: [], actors: [],
    mines: [], decals: [], fx: [], pops: [],
    harvY: 0, harvSpeed: 28,
    segPassed: 0, finishOrder: [], rank: 0,
    shake: 0, flash: 0, banner: null,
    winT: 0, loseT: 0, cardShown: false, result: null,
    shoveCd: 0, raf: 0, last: 0, padBound: false
  };

  /* ---------------- DOM ---------------- */
  let elHearts = null, elBar = null, elStorm = null, elTime = null;
  let elHeat = null, elHeatFill = null, elHeatLabel = null;

  function cacheDom() {
    elHearts = $('#raidHearts');
    elBar = $('#raidBar');
    elStorm = $('#raidStormMark');
    elTime = $('#raidTime');
    elHeat = $('#raidHeat');
    elHeatFill = $('#raidHeatFill');
    elHeatLabel = elHeat ? elHeat.querySelector('span') : null;
  }

  function sx(wx) { return wx * G.s + G.offX; }
  function sy(wy) { return (wy - G.camY) * G.s; }

  /* ---------------- 尺寸 ---------------- */
  function resize() {
    const cv = $('#raidStage');
    if (!cv) return;
    const r = cv.getBoundingClientRect();
    G.W = Math.max(300, Math.round(r.width));
    G.H = Math.max(320, Math.round(r.height));
    G.dpr = Math.min(2, global.devicePixelRatio || 1);
    cv.width = Math.round(G.W * G.dpr);
    cv.height = Math.round(G.H * G.dpr);
    G.ctx = cv.getContext('2d');
    if (G.ctx) G.ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);

    G.s = clamp(Math.min(G.W * 0.96 / CFG.worldW, Math.max(0.6, G.H / 500)), 0.56, 1.72);
    G.viewH = G.H / G.s;
    G.offX = (G.W - CFG.worldW * G.s) / 2;
  }

  /* ---------------- 雷区生成（每天同一片） ---------------- */
  function buildField() {
    const base = hash32(dayKey() + '|machine.party.minefield');
    G.mines = [];
    G.decals = [];

    for (let seg = 0; seg < CFG.segs; seg++) {
      const rng = mulberry32((base + seg * 7919 + 13) >>> 0);

      /* 地面杂物：裂缝 / 碎块 / 油污 */
      for (let i = 0; i < 62; i++) {
        const kindRoll = rng();
        G.decals.push({
          x: CFG.wall + 18 + rng() * (CFG.worldW - CFG.wall * 2 - 36),
          y: -(seg * CFG.segLen) - 40 - rng() * (CFG.segLen - 80),
          kind: kindRoll < 0.4 ? 0 : (kindRoll < 0.74 ? 1 : 2),
          r: 7 + rng() * 26,
          rot: rng() * TAU,
          a: 0.08 + rng() * 0.16
        });
      }

      /* 地雷散布：满足最小间距，保证任何两颗之间都有缝可以挤过去 */
      const n = CFG.minesPerSeg + (seg === 2 ? 5 : 0);
      let guard = 0;
      let placed = 0;
      while (placed < n && guard++ < n * 80) {
        const x = CFG.wall + 34 + rng() * (CFG.worldW - CFG.wall * 2 - 68);
        const y = -(seg * CFG.segLen) - 90 - rng() * (CFG.segLen - 190);
        if (seg === 0 && y > -175) continue;   /* 出生点周围留一块空地 */
        let ok = true;
        for (let i = 0; i < G.mines.length; i++) {
          const m = G.mines[i];
          const dx = m.x - x, dy = m.y - y;
          if (dx * dx + dy * dy < CFG.mineGap * CFG.mineGap) { ok = false; break; }
        }
        if (!ok) continue;
        G.mines.push({
          x: x, y: y, seg: seg, r: CFG.mineR,
          seen: false, boom: false, ping: 0, ph: rng() * TAU
        });
        placed++;
      }
    }
  }

  /* ---------------- 角色 ---------------- */
  function mkActor(name, color, x, y, you) {
    return {
      name: name, color: color, x: x, y: y, vx: 0, vy: 0, kx: 0, ky: 0, r: CFG.radius,
      you: !!you, face: -Math.PI / 2,
      hp: 2, crawl: false, dead: false, deadT: 0, deadWhy: '',
      finished: false, finishT: 0,
      still: 0, charge: 0, radarR: CFG.detectMove, invuln: 0,
      bob: Math.random() * TAU, trail: [], trailT: 0,
      ai: { mode: 'probe', t: 0.3, tx: x, ty: y }
    };
  }

  function resetActors() {
    const cx = CFG.worldW / 2;
    G.me = mkActor('你', '#36a08c', cx, -34, true);
    G.mates = [
      mkActor('铁柱', '#e2574c', cx - 148, -58, false),
      mkActor('扳手', '#e0a233', cx + 146, -64, false),
      mkActor('螺丝', '#5d92d6', cx, -170, false)
    ];
    G.actors = [G.me].concat(G.mates);
    G.finishOrder = [];
    G.rank = 0;
    G.segPassed = 0;
    G.harvY = CFG.harvStart;
    G.harvSpeed = 56;
  }

  /* ---------------- 移动 / 感知 ---------------- */
  function moveActor(p, dt, tx, ty) {
    const k = p.dead ? 5 : 11;
    p.vx = lerp(p.vx, tx, Math.min(1, dt * k));
    p.vy = lerp(p.vy, ty, Math.min(1, dt * k));
    p.x += (p.vx + p.kx) * dt;
    p.y += (p.vy + p.ky) * dt;
    p.kx = lerp(p.kx, 0, Math.min(1, dt * 7));
    p.ky = lerp(p.ky, 0, Math.min(1, dt * 7));
    p.x = clamp(p.x, CFG.wall + p.r + 2, CFG.worldW - CFG.wall - p.r - 2);
    p.y = clamp(p.y, -TOTAL + 8, 148);

    const sp = Math.hypot(p.vx, p.vy);
    if (sp > 18) p.face = Math.atan2(p.vy, p.vx);
    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);

    if (p.crawl && !p.dead) {
      p.trailT += dt;
      if (p.trailT > 0.05) {
        p.trailT = 0;
        p.trail.push({ x: p.x, y: p.y, a: 0.55 });
        if (p.trail.length > 30) p.trail.shift();
      }
    }
    for (let i = 0; i < p.trail.length; i++) p.trail[i].a -= dt * 0.3;
  }

  function senseActor(p, dt) {
    if (p.dead || p.finished) {
      p.still = 0; p.charge = 0; p.radarR = CFG.detectMove;
      return;
    }
    const sp = Math.hypot(p.vx, p.vy);
    if (sp < 16) p.still += dt; else p.still = 0;
    p.charge = clamp(p.still / CFG.charge, 0, 1);
    p.radarR = CFG.detectMove + (CFG.detectR - CFG.detectMove) * p.charge;

    const rr = p.radarR + 3;
    for (let i = 0; i < G.mines.length; i++) {
      const m = G.mines[i];
      if (m.seen || m.boom) continue;
      const dx = m.x - p.x, dy = m.y - p.y;
      if (dx * dx + dy * dy < rr * rr) {
        m.seen = true;
        m.ping = 1;
      }
    }
  }

  function checkMines(p) {
    if (p.dead || p.finished || p.invuln > 0) return;
    for (let i = 0; i < G.mines.length; i++) {
      const m = G.mines[i];
      if (m.boom) continue;
      const dx = m.x - p.x, dy = m.y - p.y;
      const rr = p.r + m.r - 3;
      if (dx * dx + dy * dy < rr * rr) { boom(m, p); return; }
    }
  }

  /* ---------------- 爆炸 / 死亡 ---------------- */
  function boom(m, p) {
    m.boom = true;
    m.ping = 0;
    explode(m.x, m.y, 1);
    /* 自己踩雷才给全屏红闪和强震，队友炸就轻一点，别糊住画面 */
    G.shake = Math.max(G.shake, p.you ? 1 : 0.5);
    G.flash = Math.max(G.flash, p.you ? 0.75 : 0.3);

    const dx = p.x - m.x, dy = p.y - m.y;
    const d = Math.hypot(dx, dy) || 1;
    p.kx = (dx / d) * 460;
    p.ky = (dy / d) * 460;
    p.invuln = 1.5;

    if (p.hp > 1) {
      p.hp = 1;
      p.crawl = true;
      p.trailT = 0;
      addPop(p.x, p.y - 18, p.you ? '下半身没了' : p.name + ' 被炸断腿', '#ffb0a0');
    } else {
      kill(p, 'boom');
    }
  }

  function kill(p, why) {
    if (p.dead) return;
    p.dead = true;
    p.deadT = 0;
    p.deadWhy = why;
    p.vx = 0;
    p.vy = 0;
    explode(p.x, p.y, 0.8);
    G.shake = Math.max(G.shake, 0.9);

    if (p.you) {
      G.state = 'lose';
      G.loseT = 0;
      const st = stats();
      st.played = (st.played | 0) + 1;
      saveStats(st);
      G.result = {
        win: false, time: G.time, coins: 0, clears: st.clears | 0, best: st.best,
        progress: clamp((-p.y) / TOTAL, 0, 1), why: why
      };
    } else {
      addPop(p.x, p.y - 18, p.name + ' 被碾压', '#ff8f80');
    }
  }

  function finishRace(p) {
    if (p.finished || p.dead) return;
    p.finished = true;
    p.finishT = 0;
    G.finishOrder.push(p);
    if (p.you) {
      G.rank = G.finishOrder.length;
      win();
    } else {
      addPop(p.x, p.y - 22, p.name + ' 先到了', '#ffe08a');
    }
  }

  function win() {
    if (G.state !== 'run') return;
    G.state = 'win';
    G.winT = 0;

    const st = stats();
    const today = dayKey();
    let coins = 8;
    if (st.firstDay !== today) { coins = 25; st.firstDay = today; }
    st.clears = (st.clears | 0) + 1;
    st.played = (st.played | 0) + 1;
    const t = Math.round(G.time * 10) / 10;
    if (!st.best || t < st.best) st.best = t;
    saveStats(st);

    G.result = {
      win: true, time: G.time, coins: coins, clears: st.clears, best: st.best,
      rank: G.rank || 1, total: G.finishOrder.length
    };

    if (global.SHOP) {
      global.SHOP.wallet.coins += coins;
      global.SHOP.save();
      global.SHOP.paintChip();
    }
  }

  /* ---------------- 队友 AI ---------------- */
  function aiThink(m, dt) {
    if (m.dead || m.finished) return { x: 0, y: 0 };
    const ai = m.ai;
    ai.t -= dt;

    if (ai.mode === 'step') {
      /* 前方有没探明的雷就刹住，先扫出来再走（队友不至于送死） */
      if (!m.crawl) {
        for (let i = 0; i < G.mines.length; i++) {
          const mi = G.mines[i];
          if (mi.seen || mi.boom) continue;
          if (Math.hypot(mi.x - m.x, mi.y - m.y) < 46) {
            ai.mode = 'probe';
            ai.t = 0.5 + Math.random() * 0.35;
            return { x: 0, y: 0 };
          }
        }
      }
      const dx = ai.tx - m.x, dy = ai.ty - m.y;
      const d = Math.hypot(dx, dy);
      if (d < 10 || ai.t <= 0) {
        ai.mode = 'probe';
        ai.t = 0.5 + Math.random() * 0.45;
        return { x: 0, y: 0 };
      }
      const sp = (m.crawl ? CFG.crawlMul : 1) * 104;
      return { x: (dx / d) * sp, y: (dy / d) * sp };
    }

    if (ai.t <= 0) pickStep(m);
    return { x: 0, y: 0 };
  }

  function pickStep(p) {
    let best = null;
    let bestCost = 1e9;
    for (let i = 0; i < 16; i++) {
      const nx = clamp(p.x + (Math.random() - 0.5) * 176,
        CFG.wall + 30, CFG.worldW - CFG.wall - 30);
      const ny = clamp(p.y - (42 + Math.random() * 58), -TOTAL + 40, 140);
      let cost = Math.random() * 26;

      for (let j = 0; j < G.mines.length; j++) {
        const m = G.mines[j];
        if (!m.seen || m.boom) continue;
        /* 采样这条走上最危险的一点 */
        let worst = 1e9;
        for (let k = 1; k <= 4; k++) {
          const tt = k / 4;
          const px = p.x + (nx - p.x) * tt;
          const py = p.y + (ny - p.y) * tt;
          const d = Math.hypot(m.x - px, m.y - py);
          if (d < worst) worst = d;
        }
        if (worst < 52) cost += 400;
        else if (worst < 84) cost += 60;
      }

      cost += Math.abs(nx - CFG.worldW / 2) * 0.22;
      cost += Math.abs(ny - (p.y - 82)) * 0.08;
      if (cost < bestCost) { bestCost = cost; best = { x: nx, y: ny }; }
    }

    p.ai.mode = 'step';
    p.ai.t = 0.5 + Math.random() * 0.4;
    p.ai.tx = best.x;
    p.ai.ty = best.y;
  }

  function shove() {
    const p = G.me;
    if (!p || G.state !== 'run' || p.dead) return;
    if (G.shoveCd > 0) return;
    G.shoveCd = CFG.shoveCd;

    let hit = 0;
    for (let i = 0; i < G.mates.length; i++) {
      const m = G.mates[i];
      if (m.dead || m.finished) continue;
      const dx = m.x - p.x, dy = m.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > CFG.shoveR || d < 0.1) continue;
      m.kx += (dx / d) * 420;
      m.ky += (dy / d) * 420;
      m.invuln = 0;
      hit++;
      addPop(m.x, m.y - 16, '被推了一把', '#cfe6ff');
    }
    G.shake = Math.max(G.shake, 0.22);
    for (let i = 0; i < 7; i++) {
      G.fx.push({
        type: 1, x: p.x, y: p.y, r: 6, max: 40,
        life: 0.34, t: 0, color: hit ? '255,224,150' : '200,210,220'
      });
    }
    if (!hit) addPop(p.x, p.y - 20, '身边没人', '#b9c2cc');
  }

  /* ---------------- 特效 ---------------- */
  function explode(x, y, scale) {
    G.fx.push({ type: 1, x: x, y: y, r: 8, max: 150 * scale, life: 0.5, t: 0, color: '255,196,110' });
    G.fx.push({ type: 1, x: x, y: y, r: 4, max: 84 * scale, life: 0.34, t: 0, color: '255,250,230' });
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * TAU;
      const sp = 90 + Math.random() * 260;
      G.fx.push({
        type: 0, x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.4 + Math.random() * 0.6, t: 0,
        size: 1.5 + Math.random() * 3.2,
        color: Math.random() < 0.5 ? '255,178,70' : '226,86,72'
      });
    }
    G.pops.push({ text: '', x: x, y: y, t: 0, life: 0 });
  }

  function addPop(x, y, text, color) {
    G.pops.push({ text: text, x: x, y: y, t: 0, life: 1.5, color: color || '#fff' });
  }

  function updateFx(dt) {
    for (let i = 0; i < G.mines.length; i++) {
      if (G.mines[i].ping > 0) G.mines[i].ping = Math.max(0, G.mines[i].ping - dt * 1.8);
    }
    for (let i = G.fx.length - 1; i >= 0; i--) {
      const f = G.fx[i];
      f.t += dt;
      if (f.t >= f.life) { G.fx.splice(i, 1); continue; }
      if (f.type === 0) {
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.vx *= 0.94;
        f.vy *= 0.94;
      }
    }
    for (let i = G.pops.length - 1; i >= 0; i--) {
      const p = G.pops[i];
      p.t += dt;
      if (p.t >= p.life) G.pops.splice(i, 1);
    }
  }

  /* ---------------- 更新 ---------------- */
  function update(dt) {
    G.t += dt;
    if (G.state === 'run') G.time += dt;
    G.shake = Math.max(0, G.shake - dt * 2.4);
    if (G.flash > 0) G.flash = Math.max(0, G.flash - dt * 2.8);
    if (G.shoveCd > 0) G.shoveCd = Math.max(0, G.shoveCd - dt);

    const p = G.me;
    if (!p) return;

    /* --- 玩家 --- */
    const ix = (G.keys.right ? 1 : 0) - (G.keys.left ? 1 : 0);
    const iy = (G.keys.down ? 1 : 0) - (G.keys.up ? 1 : 0);
    const canMove = G.state === 'run' && !p.dead && !p.finished;
    let tx = 0, ty = 0;
    if (canMove && (ix || iy)) {
      const len = Math.hypot(ix, iy) || 1;
      const nx = ix / len, ny = iy / len;
      const mul = p.crawl ? CFG.crawlMul : 1;
      tx = nx * CFG.strafe * mul;
      ty = ny * (ny < 0 ? CFG.walk : CFG.back) * mul;
    }
    moveActor(p, dt, tx, ty);
    senseActor(p, dt);

    /* --- 队友（开局前不动，免得开局就被人探完） --- */
    if (G.state === 'run') {
      for (let i = 0; i < G.mates.length; i++) {
        const m = G.mates[i];
        const mt = aiThink(m, dt);
        moveActor(m, dt, mt.x, mt.y);
        senseActor(m, dt);
      }
    }

    if (G.state === 'run') {
      /* --- 踩雷 --- */
      for (let i = 0; i < G.actors.length; i++) checkMines(G.actors[i]);

      /* --- 滚筒推进 --- */
      G.harvSpeed = 56 + G.segPassed * 3 + Math.min(8, G.time * 0.12);
      G.harvY -= G.harvSpeed * dt;
      for (let i = 0; i < G.actors.length; i++) {
        const a = G.actors[i];
        if (a.dead || a.finished) continue;
        if (a.y > G.harvY - 32) kill(a, 'crush');
      }

      /* --- 段落 --- */
      const passed = clamp(Math.floor((-p.y) / CFG.segLen), 0, CFG.segs);
      if (passed > G.segPassed) {
        G.segPassed = passed;
        if (passed < CFG.segs) banner('第 ' + (passed + 1) + ' 段 / ' + CFG.segs, '闸门过了，滚筒还在追');
        else banner('出口就在前面', '先到的人分最高');
      }
      if (-p.y >= TOTAL - 18) finishRace(p);
      for (let i = 0; i < G.mates.length; i++) {
        const m = G.mates[i];
        if (!m.dead && !m.finished && -m.y >= TOTAL - 18) finishRace(m);
      }
    }

    /* 滚筒逼近时镜头往后让一点，让人看见追兵 */
    let camT = p.y - G.viewH * 0.7;
    const chaseGap = G.harvY - p.y;
    if (chaseGap < 320) camT += (320 - chaseGap) * 0.3;
    G.camY = clamp(camT, -TOTAL - 210, 260);

    updateFx(dt);

    if (G.state === 'win' && G.winT !== null) {
      G.winT += dt;
      if (G.winT > 1.25 && !G.cardShown) showResult();
    }
    if (G.state === 'lose') {
      G.loseT += dt;
      if (G.loseT > 1.1 && !G.cardShown) showResult();
    }
  }

  /* ---------------- 绘制：地面 ---------------- */
  function drawFloor(c) {
    const s = G.s;
    const gx0 = sx(0), gx1 = sx(CFG.worldW);
    const wy0 = G.camY - 30, wy1 = G.camY + G.viewH + 30;

    const g = c.createLinearGradient(0, 0, 0, G.H);
    g.addColorStop(0, '#26282e');
    g.addColorStop(0.45, '#2d3037');
    g.addColorStop(1, '#23252b');
    c.fillStyle = g;
    c.fillRect(gx0, 0, gx1 - gx0, G.H);

    const T = 82;
    const y0 = Math.floor(wy0 / T) * T;
    for (let wy = y0; wy < wy1; wy += T) {
      const py = sy(wy);
      const row = Math.round(wy / T);
      for (let wx = 0; wx < CFG.worldW; wx += T) {
        if ((row * 7 + Math.round(wx / T) * 3) % 11 === 0) {
          c.fillStyle = 'rgba(255,255,255,.010)';
          c.fillRect(sx(wx) + 2, py + 2, T * s - 4, T * s - 4);
        }
      }
    }

    c.strokeStyle = 'rgba(255,255,255,.032)';
    c.lineWidth = 1;
    c.beginPath();
    for (let wy = y0; wy < wy1; wy += T) {
      const py = sy(wy);
      c.moveTo(gx0, py); c.lineTo(gx1, py);
    }
    for (let wx = 0; wx <= CFG.worldW; wx += T) {
      const px = sx(wx);
      c.moveTo(px, 0); c.lineTo(px, G.H);
    }
    c.stroke();

    /* 杂物 */
    for (let i = 0; i < G.decals.length; i++) {
      const d = G.decals[i];
      const py = sy(d.y);
      if (py < -50 || py > G.H + 50) continue;
      const px = sx(d.x);
      const r = d.r * s;
      c.save();
      c.translate(px, py);
      c.rotate(d.rot);
      if (d.kind === 0) {
        c.strokeStyle = 'rgba(0,0,0,' + d.a + ')';
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(-r, 0);
        c.lineTo(-r * 0.18, r * 0.26);
        c.lineTo(r * 0.2, -r * 0.2);
        c.lineTo(r, r * 0.1);
        c.stroke();
      } else if (d.kind === 1) {
        c.fillStyle = 'rgba(17,18,22,' + (0.2 + d.a) + ')';
        c.beginPath();
        c.moveTo(-r * 0.6, r * 0.3);
        c.lineTo(-r * 0.2, -r * 0.5);
        c.lineTo(r * 0.5, -r * 0.3);
        c.lineTo(r * 0.7, r * 0.45);
        c.closePath();
        c.fill();
      } else {
        const gg = c.createRadialGradient(0, 0, 0, 0, 0, r);
        gg.addColorStop(0, 'rgba(9,11,14,' + (0.26 + d.a) + ')');
        gg.addColorStop(1, 'rgba(9,11,14,0)');
        c.fillStyle = gg;
        c.beginPath();
        c.ellipse(0, 0, r, r * 0.72, 0, 0, TAU);
        c.fill();
      }
      c.restore();
    }
  }

  /* ---------------- 绘制：段落闸门 / 出口 ---------------- */
  function drawGuides(c) {
    const s = G.s;
    for (let k = 1; k <= CFG.segs; k++) {
      const wy = -k * CFG.segLen;
      const py = sy(wy);
      if (py < -70 || py > G.H + 70) continue;
      const bandH = 13 * s;

      c.save();
      c.beginPath();
      c.rect(sx(0), py - bandH / 2, CFG.worldW * s, bandH);
      c.clip();
      for (let i = -50; i < CFG.worldW + 50; i += 24) {
        c.fillStyle = (Math.round(i / 24) % 2 === 0) ? 'rgba(228,190,80,.42)' : 'rgba(26,27,32,.85)';
        c.beginPath();
        c.moveTo(sx(i), py - bandH / 2);
        c.lineTo(sx(i + 15), py - bandH / 2);
        c.lineTo(sx(i + 15 - 11), py + bandH / 2);
        c.lineTo(sx(i - 11), py + bandH / 2);
        c.closePath();
        c.fill();
      }
      c.restore();

      c.fillStyle = 'rgba(255,255,255,.16)';
      c.font = '900 ' + Math.round(clamp(11 * s, 9, 17)) + 'px system-ui, -apple-system, sans-serif';
      c.textAlign = 'center';
      if (k < CFG.segs) {
        c.fillText('第 ' + k + ' 段 · SECTOR ' + k, sx(CFG.worldW / 2), py - 14 * s);
      } else {
        /* 出口：尽头的气闸门 */
        const bandX = sx(0), bandW = CFG.worldW * s;
        const wallH = 124 * s;
        const wg = c.createLinearGradient(0, py, 0, py - wallH);
        wg.addColorStop(0, '#1b1e24');
        wg.addColorStop(0.55, '#101216');
        wg.addColorStop(1, '#08090c');
        c.fillStyle = wg;
        c.fillRect(bandX, py - wallH, bandW, wallH);

        /* 门框 */
        const dw = 152 * s, dh = wallH * 0.78;
        const dx = sx(CFG.worldW / 2) - dw / 2;
        const dg = c.createLinearGradient(0, py, 0, py - dh);
        dg.addColorStop(0, 'rgba(126,232,180,.22)');
        dg.addColorStop(1, 'rgba(126,232,180,.02)');
        c.fillStyle = dg;
        c.fillRect(dx, py - dh, dw, dh);
        c.strokeStyle = 'rgba(126,232,180,.52)';
        c.lineWidth = 3 * s;
        c.strokeRect(dx, py - dh, dw, dh);

        /* 门楣指示灯 */
        c.fillStyle = '#14161b';
        c.fillRect(dx - 14 * s, py - dh - 21 * s, dw + 28 * s, 21 * s);
        c.fillStyle = 'rgba(126,232,180,.9)';
        c.font = '900 ' + Math.round(clamp(13.5 * s, 11, 22)) + 'px system-ui, -apple-system, sans-serif';
        c.fillText('EXIT', sx(CFG.worldW / 2), py - dh - 5 * s);

        c.fillStyle = 'rgba(255,255,255,.3)';
        c.font = '900 ' + Math.round(clamp(10 * s, 8, 14)) + 'px system-ui, -apple-system, sans-serif';
        c.fillText('先到的人分最高', sx(CFG.worldW / 2), py - 22 * s);
      }
    }
    c.textAlign = 'left';
  }

  /* ---------------- 绘制：墙 ---------------- */
  function drawWalls(c) {
    const s = G.s;
    const lx = sx(CFG.wall), rx = sx(CFG.worldW - CFG.wall);

    const g1 = c.createLinearGradient(lx - 70 * s, 0, lx, 0);
    g1.addColorStop(0, '#08090c');
    g1.addColorStop(0.72, '#101216');
    g1.addColorStop(1, '#1d2024');
    c.fillStyle = g1;
    c.fillRect(0, 0, lx, G.H);

    const g2 = c.createLinearGradient(rx + 70 * s, 0, rx, 0);
    g2.addColorStop(0, '#08090c');
    g2.addColorStop(0.72, '#101216');
    g2.addColorStop(1, '#1d2024');
    c.fillStyle = g2;
    c.fillRect(rx, 0, G.W - rx, G.H);

    /* 钢板接缝 + 铆钉 */
    const step = 96;
    c.strokeStyle = 'rgba(0,0,0,.62)';
    c.lineWidth = 2;
    const y0 = Math.floor(G.camY / step) * step;
    for (let wy = y0; wy < G.camY + G.viewH + step; wy += step) {
      const py = sy(wy);
      c.beginPath();
      c.moveTo(0, py); c.lineTo(lx - 4, py);
      c.moveTo(rx + 4, py); c.lineTo(G.W, py);
      c.stroke();

      c.fillStyle = 'rgba(255,255,255,.08)';
      for (let i = 0; i < 3; i++) {
        const off = (i - 1) * 9 * s;
        c.beginPath(); c.arc(lx - 11 * s + off, py - 12 * s, 1.6 * s, 0, TAU); c.fill();
        c.beginPath(); c.arc(rx + 11 * s - off, py - 12 * s, 1.6 * s, 0, TAU); c.fill();
      }
    }

    /* 警示灯 */
    for (let wy = Math.floor(G.camY / 320) * 320; wy < G.camY + G.viewH + 320; wy += 320) {
      const py = sy(wy);
      const pulse = 0.55 + 0.45 * Math.sin(G.t * 2 + wy * 0.01);
      /* 墙上的琥珀色警示灯（刻意和地雷的红点区分开） */
      c.fillStyle = 'rgba(255,176,88,' + (0.12 * pulse) + ')';
      c.beginPath(); c.arc(lx - 14 * s, py, 18 * s, 0, TAU); c.fill();
      c.beginPath(); c.arc(rx + 14 * s, py, 18 * s, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,196,120,' + (0.35 + 0.35 * pulse) + ')';
      c.beginPath(); c.arc(lx - 14 * s, py, 3.2 * s, 0, TAU); c.fill();
      c.beginPath(); c.arc(rx + 14 * s, py, 3.2 * s, 0, TAU); c.fill();
    }

    /* 墙外的桁架与管道，免得两侧一片死黑 */
    const cols = [0.2, 0.46, 0.72];
    for (let i = 0; i < cols.length; i++) {
      const xs = [lx * cols[i], rx + (G.W - rx) * cols[i]];
      for (let j = 0; j < xs.length; j++) {
        const x = xs[j];
        const pg = c.createLinearGradient(x - 5 * s, 0, x + 5 * s, 0);
        pg.addColorStop(0, '#06070a');
        pg.addColorStop(0.42, '#191c22');
        pg.addColorStop(1, '#07080b');
        c.fillStyle = pg;
        c.fillRect(x - 5 * s, 0, 10 * s, G.H);
        c.fillStyle = 'rgba(255,255,255,.028)';
        c.fillRect(x - 1.2 * s, 0, 1.5 * s, G.H);
      }
    }
    const braceStep = 260;
    c.strokeStyle = 'rgba(255,255,255,.03)';
    c.lineWidth = 3 * s;
    c.beginPath();
    for (let wy2 = Math.floor(G.camY / braceStep) * braceStep; wy2 < G.camY + G.viewH + braceStep; wy2 += braceStep) {
      const py2 = sy(wy2);
      c.moveTo(0, py2); c.lineTo(lx - 8 * s, py2);
      c.moveTo(rx + 8 * s, py2); c.lineTo(G.W, py2);
    }
    c.stroke();

    /* 内侧投影 */
    const sl = c.createLinearGradient(lx, 0, lx + 30 * s, 0);
    sl.addColorStop(0, 'rgba(0,0,0,.45)');
    sl.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = sl;
    c.fillRect(lx, 0, 30 * s, G.H);

    const sr = c.createLinearGradient(rx, 0, rx - 30 * s, 0);
    sr.addColorStop(0, 'rgba(0,0,0,.45)');
    sr.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = sr;
    c.fillRect(rx - 30 * s, 0, 30 * s, G.H);
  }

  /* ---------------- 绘制：地雷 ---------------- */
  function drawMines(c) {
    const s = G.s;
    for (let i = 0; i < G.mines.length; i++) {
      const m = G.mines[i];
      if (!m.seen || m.boom) continue;
      const py = sy(m.y);
      if (py < -40 || py > G.H + 40) continue;
      const px = sx(m.x);
      const pulse = 0.5 + 0.5 * Math.sin(G.t * 4 + m.ph);

      const rg = c.createRadialGradient(px, py, 0, px, py, 32 * s);
      rg.addColorStop(0, 'rgba(255,76,64,' + (0.14 + 0.1 * pulse) + ')');
      rg.addColorStop(1, 'rgba(255,76,64,0)');
      c.fillStyle = rg;
      c.beginPath(); c.arc(px, py, 32 * s, 0, TAU); c.fill();

      c.fillStyle = '#3b4047';
      c.beginPath(); c.arc(px, py, m.r * s, 0, TAU); c.fill();
      c.strokeStyle = '#14161a';
      c.lineWidth = 2;
      c.stroke();

      c.fillStyle = 'rgba(255,74,60,' + (0.6 + 0.4 * pulse) + ')';
      c.beginPath(); c.arc(px, py, 4.4 * s, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(255,200,190,.45)';
      c.lineWidth = 1;
      c.beginPath(); c.arc(px, py, 4.4 * s + 1.2, 0, TAU); c.stroke();

      if (m.ping > 0) {
        c.strokeStyle = 'rgba(255,214,130,' + m.ping + ')';
        c.lineWidth = 2.4;
        c.beginPath();
        c.arc(px, py, (10 + (1 - m.ping) * 38) * s, 0, TAU);
        c.stroke();
      }

      const fx = px + 13 * s, fy = py - 4 * s;
      c.strokeStyle = 'rgba(234,228,214,.75)';
      c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(fx, fy); c.lineTo(fx, fy - 13 * s); c.stroke();
      c.fillStyle = 'rgba(226,90,79,.85)';
      c.beginPath();
      c.moveTo(fx, fy - 13 * s);
      c.lineTo(fx + 9 * s, fy - 10 * s);
      c.lineTo(fx, fy - 7 * s);
      c.closePath();
      c.fill();
    }
  }

  /* ---------------- 绘制：滚筒 ---------------- */
  function drawHarvester(c) {
    const s = G.s;
    const py = sy(G.harvY);
    if (py < -260) return;

    const left = sx(0) - 40;
    const width = CFG.worldW * s + 80;

    /* 身后的黑体 */
    const bg = c.createLinearGradient(0, py, 0, py + 340 * s);
    bg.addColorStop(0, 'rgba(58,44,42,.98)');
    bg.addColorStop(0.55, 'rgba(38,28,28,.94)');
    bg.addColorStop(1, 'rgba(24,18,18,0)');
    c.fillStyle = bg;
    c.fillRect(left, py + 10 * s, width, 340 * s);

    /* 阴影先压在路面上 */
    c.save();
    c.globalAlpha = 0.5;
    c.fillStyle = '#0b0c0f';
    c.fillRect(left, py - 26 * s, width, 22 * s);
    c.restore();

    /* 滚筒主体 */
    const h = 40 * s;
    const grad = c.createLinearGradient(0, py, 0, py + h);
    grad.addColorStop(0, '#6c615d');
    grad.addColorStop(0.45, '#4a413e');
    grad.addColorStop(1, '#2b2524');
    c.fillStyle = grad;
    c.beginPath();
    if (c.roundRect) c.roundRect(left, py, width, h, 10 * s);
    else c.rect(left, py, width, h);
    c.fill();
    c.strokeStyle = '#14120f';
    c.lineWidth = 3;
    c.stroke();

    /* 转动的条纹 */
    c.save();
    c.beginPath();
    if (c.roundRect) c.roundRect(left, py, width, h, 10 * s);
    else c.rect(left, py, width, h);
    c.clip();
    const off = (G.time * 190) % (26 * s);
    for (let i = -1; i < CFG.worldW / 26 + 2; i++) {
      const x = left + i * 26 * s - off;
      c.fillStyle = 'rgba(255,255,255,.07)';
      c.beginPath();
      c.moveTo(x, py);
      c.lineTo(x + 10 * s, py);
      c.lineTo(x + 10 * s - 8 * s, py + h);
      c.lineTo(x - 8 * s, py + h);
      c.closePath();
      c.fill();
    }
    c.restore();

    /* 尖刺（朝前进方向） */
    c.fillStyle = '#8e837d';
    for (let i = 0; i < CFG.worldW / 34 + 1; i++) {
      const x = left + i * 34 * s + 10 * s;
      c.beginPath();
      c.moveTo(x - 8 * s, py + 2);
      c.lineTo(x, py - 15 * s);
      c.lineTo(x + 8 * s, py + 2);
      c.closePath();
      c.fill();
    }

    /* 两端红灯 */
    const pulse = 0.55 + 0.45 * Math.sin(G.t * 6);
    [left + 16 * s, left + width - 16 * s].forEach(function (x) {
      c.fillStyle = 'rgba(255,70,56,' + (0.18 * pulse) + ')';
      c.beginPath(); c.arc(x, py + h / 2, 26 * s, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,90,72,' + (0.55 + 0.4 * pulse) + ')';
      c.beginPath(); c.arc(x, py + h / 2, 5 * s, 0, TAU); c.fill();
    });

    /* 扬尘 */
    for (let i = 0; i < 9; i++) {
      const t = (G.t * 0.6 + i * 0.13) % 1;
      const a = (1 - t) * 0.2;
      const x = left + ((i * 137) % Math.max(1, Math.floor(width)));
      c.fillStyle = 'rgba(196,176,152,' + a + ')';
      c.beginPath();
      c.arc(x, py - t * 60 * s, (8 + t * 22) * s, 0, TAU);
      c.fill();
    }
  }

  /* ---------------- 绘制：人 ---------------- */
  function drawActor(c, p) {
    const s = G.s * 1.28;
    const px = sx(p.x), py = sy(p.y);
    const r = p.r * s;

    /* 爬行拖痕 */
    if (p.trail.length) {
      c.save();
      for (let i = 0; i < p.trail.length; i++) {
        const tr = p.trail[i];
        const tx = sx(tr.x), ty = sy(tr.y);
        c.globalAlpha = Math.max(0, tr.a) * 0.5;
        c.fillStyle = '#5a1f1c';
        c.beginPath();
        c.ellipse(tx, ty + 2 * s, r * 0.9, r * 0.55, 0, 0, TAU);
        c.fill();
      }
      c.restore();
    }

    /* 影子 */
    c.save();
    c.globalAlpha = p.dead ? 0.15 : 0.34;
    c.fillStyle = '#08090c';
    c.beginPath();
    c.ellipse(px + 2 * s, py + 5 * s, r * 1.1, r * 0.62, 0, 0, TAU);
    c.fill();
    c.restore();

    /* 敌我识别圈 */
    c.lineWidth = 2;
    c.strokeStyle = p.you
      ? 'rgba(90,232,200,.55)'
      : 'rgba(255,255,255,.14)';
    c.beginPath();
    c.ellipse(px, py + 4 * s, r * 1.15, r * 0.66, 0, 0, TAU);
    c.stroke();

    c.save();
    c.translate(px, py);
    c.rotate(p.face + Math.PI / 2);   /* 局部坐标里 -y 是「前」 */

    if (p.dead) c.globalAlpha = Math.max(0, 1 - p.deadT / 2.2);

    const body = p.crawl ? '#5b4a44' : p.color;
    const dark = 'rgba(0,0,0,.35)';

    if (p.crawl) {
      /* 残躯：拉长的身体 + 断腿火花 */
      c.fillStyle = 'rgba(0,0,0,.25)';
      c.beginPath(); c.ellipse(0, 0, 10 * s, 17 * s, 0, 0, TAU); c.fill();
      c.fillStyle = body;
      c.beginPath(); c.ellipse(0, -1 * s, 9.4 * s, 15 * s, 0, 0, TAU); c.fill();
      /* 断口 */
      c.fillStyle = '#3a2a26';
      c.beginPath(); c.ellipse(0, 12 * s, 7 * s, 5 * s, 0, 0, TAU); c.fill();
      const flick = 0.5 + 0.5 * Math.sin(G.t * 22);
      c.fillStyle = 'rgba(255,170,90,' + (0.45 + 0.4 * flick) + ')';
      c.beginPath(); c.arc(0, 14 * s, 2.6 * s, 0, TAU); c.fill();
      /* 前伸的手 */
      c.fillStyle = '#e8bb98';
      c.beginPath(); c.ellipse(-7 * s, -10 * s, 3.2 * s, 4.4 * s, -0.5, 0, TAU); c.fill();
      c.beginPath(); c.ellipse(7 * s, -10 * s, 3.2 * s, 4.4 * s, 0.5, 0, TAU); c.fill();
    } else {
      /* 腿 */
      c.fillStyle = '#2f333a';
      c.beginPath(); c.ellipse(-5 * s, 7 * s, 4.2 * s, 5.6 * s, 0, 0, TAU); c.fill();
      c.beginPath(); c.ellipse(5 * s, 7 * s, 4.2 * s, 5.6 * s, 0, 0, TAU); c.fill();
      /* 背包 */
      c.fillStyle = 'rgba(40,38,44,.9)';
      c.beginPath(); c.ellipse(0, 5 * s, 8.4 * s, 6.4 * s, 0, 0, TAU); c.fill();
      /* 身体 */
      c.fillStyle = body;
      c.beginPath(); c.ellipse(0, 0, 11 * s, 13 * s, 0, 0, TAU); c.fill();
      c.strokeStyle = dark;
      c.lineWidth = 1.6;
      c.stroke();
      /* 肩甲 */
      c.fillStyle = 'rgba(0,0,0,.22)';
      c.beginPath(); c.ellipse(-9.6 * s, -1 * s, 4.2 * s, 6 * s, 0.2, 0, TAU); c.fill();
      c.beginPath(); c.ellipse(9.6 * s, -1 * s, 4.2 * s, 6 * s, -0.2, 0, TAU); c.fill();
      /* 手 */
      c.fillStyle = '#e8bb98';
      c.beginPath(); c.ellipse(-11 * s, -5 * s, 3 * s, 4 * s, 0.3, 0, TAU); c.fill();
      c.beginPath(); c.ellipse(11 * s, -5 * s, 3 * s, 4 * s, -0.3, 0, TAU); c.fill();
    }

    /* 头 + 安全帽 */
    const hy = p.crawl ? -14 * s : -4 * s;
    c.fillStyle = '#f0c7a4';
    c.beginPath(); c.arc(0, hy, 7.6 * s, 0, TAU); c.fill();
    c.fillStyle = shade(p.color);
    c.beginPath();
    c.arc(0, hy, 8.4 * s, Math.PI * 1.06, Math.PI * 1.94);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,.3)';
    c.lineWidth = 1.2;
    c.stroke();
    /* 帽灯 */
    c.fillStyle = 'rgba(255,238,180,.95)';
    c.beginPath(); c.arc(0, hy - 7.2 * s, 1.9 * s, 0, TAU); c.fill();

    /* 探雷器（右手） */
    if (!p.dead) {
      const gx = 12 * s, gy = -9 * s;
      c.fillStyle = '#33383f';
      c.beginPath(); c.ellipse(gx, gy, 3.6 * s, 4.6 * s, 0.2, 0, TAU); c.fill();
      c.strokeStyle = '#8f96a0';
      c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(gx, gy - 3 * s); c.lineTo(gx + 5 * s, gy - 14 * s); c.stroke();
      c.fillStyle = '#4a5058';
      c.beginPath(); c.arc(gx + 5 * s, gy - 15 * s, 4.4 * s, 0, TAU); c.fill();
      c.fillStyle = 'rgba(140,240,215,.9)';
      c.beginPath(); c.arc(gx + 5 * s, gy - 15 * s, 1.7 * s, 0, TAU); c.fill();
    }

    c.restore();

    /* 探雷圈 */
    if (!p.dead && !p.finished) {
      const rr = p.radarR * s;
      c.save();
      c.lineWidth = p.charge > 0.92 ? 2 : 1.3;
      c.strokeStyle = p.you
        ? 'rgba(120,236,206,' + (0.3 + 0.45 * p.charge) + ')'
        : 'rgba(190,200,230,.16)';
      c.setLineDash([6, 8]);
      c.lineDashOffset = -G.t * 16;
      c.beginPath(); c.arc(px, py, rr, 0, TAU); c.stroke();
      c.setLineDash([]);

      if (p.charge > 0.9) {
        const a0 = G.t * 2.6 + (p.you ? 0 : 1.6);
        const gg = c.createRadialGradient(px, py, rr * 0.1, px, py, rr);
        gg.addColorStop(0, 'rgba(120,236,206,0)');
        gg.addColorStop(1, p.you ? 'rgba(120,236,206,.22)' : 'rgba(190,205,235,.10)');
        c.fillStyle = gg;
        c.beginPath();
        c.moveTo(px, py);
        c.arc(px, py, rr, a0 - 0.55, a0);
        c.closePath();
        c.fill();

        if (p.you) {
          c.fillStyle = 'rgba(150,255,225,.85)';
          c.font = '800 10px system-ui, -apple-system, sans-serif';
          c.textAlign = 'center';
          c.fillText('探测中', px, py + rr + 13);
          c.textAlign = 'left';
        }
      }
      c.restore();
    }

    /* 名牌 */
    if (!p.dead) {
      const label = p.you ? '你' : p.name;
      c.font = '800 10px system-ui, -apple-system, sans-serif';
      c.textAlign = 'center';
      const ty = py - 24 * s;
      const wdt = c.measureText(label).width;
      c.fillStyle = p.you ? 'rgba(20,60,54,.72)' : 'rgba(16,18,22,.62)';
      c.beginPath();
      if (c.roundRect) c.roundRect(px - wdt / 2 - 5, ty - 9, wdt + 10, 13, 6);
      else c.rect(px - wdt / 2 - 5, ty - 9, wdt + 10, 13);
      c.fill();
      c.fillStyle = p.you ? '#8ff0d6' : 'rgba(226,228,236,.72)';
      c.fillText(label, px, ty + 1);
      c.textAlign = 'left';
    }
  }

  function shade(hex) {
    /* 头盔用深一档的队色 */
    if (!hex || hex[0] !== '#' || hex.length !== 7) return '#2f333a';
    const r = Math.round(parseInt(hex.substr(1, 2), 16) * 0.58);
    const g = Math.round(parseInt(hex.substr(3, 2), 16) * 0.58);
    const b = Math.round(parseInt(hex.substr(5, 2), 16) * 0.58);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function drawActors(c) {
    const list = G.actors.slice().sort(function (a, b) { return a.y - b.y; });
    for (let i = 0; i < list.length; i++) drawActor(c, list[i]);
  }

  /* ---------------- 绘制：特效 ---------------- */
  function drawFx(c) {
    const s = G.s;
    for (let i = 0; i < G.fx.length; i++) {
      const f = G.fx[i];
      const k = f.t / f.life;
      const px = sx(f.x), py = sy(f.y);
      if (f.type === 0) {
        c.globalAlpha = 1 - k;
        c.fillStyle = 'rgba(' + f.color + ',1)';
        c.beginPath();
        c.arc(px, py, f.size * s * (1 - k * 0.6), 0, TAU);
        c.fill();
      } else {
        const rr = lerp(f.r, f.max, k) * s;
        c.globalAlpha = (1 - k) * 0.85;
        c.strokeStyle = 'rgba(' + f.color + ',1)';
        c.lineWidth = Math.max(1.5, (1 - k) * 6 * s);
        c.beginPath(); c.arc(px, py, rr, 0, TAU); c.stroke();
      }
    }
    c.globalAlpha = 1;

    for (let i = 0; i < G.pops.length; i++) {
      const p = G.pops[i];
      if (!p.text) continue;
      const k = p.t / p.life;
      const px = sx(p.x);
      const py = sy(p.y) - k * 26 * s;
      c.globalAlpha = Math.min(1, (1 - k) * 1.6);
      c.font = '800 ' + Math.round(clamp(11 * s, 10, 15)) + 'px system-ui, -apple-system, sans-serif';
      c.textAlign = 'center';
      c.fillStyle = 'rgba(0,0,0,.55)';
      c.fillText(p.text, px + 1, py + 1);
      c.fillStyle = p.color;
      c.fillText(p.text, px, py);
      c.textAlign = 'left';
    }
    c.globalAlpha = 1;
  }

  /* ---------------- 绘制：暗角 / 覆盖 ---------------- */
  function drawVignette(c) {
    const p = G.me;
    const cx = p ? sx(p.x) : G.W / 2;
    const cy = p ? sy(p.y) : G.H * 0.5;
    const rr = Math.max(G.W, G.H) * 0.86;
    const g = c.createRadialGradient(cx, cy, rr * 0.24, cx, cy, rr);
    g.addColorStop(0, 'rgba(6,7,10,0)');
    g.addColorStop(1, 'rgba(6,7,10,.74)');
    c.fillStyle = g;
    c.fillRect(0, 0, G.W, G.H);

    if (G.flash > 0) {
      c.fillStyle = 'rgba(255,120,80,' + (G.flash * 0.26) + ')';
      c.fillRect(0, 0, G.W, G.H);
    }

    /* 滚筒逼近警告 */
    const p2 = G.me;
    if (p2 && G.state === 'run') {
      const gap = G.harvY - p2.y;
      if (gap < 230) {
        const a = clamp(1 - gap / 230, 0, 1);
        const g2 = c.createLinearGradient(0, G.H, 0, G.H - 130);
        g2.addColorStop(0, 'rgba(200,40,30,' + (0.34 * a) + ')');
        g2.addColorStop(1, 'rgba(200,40,30,0)');
        c.fillStyle = g2;
        c.fillRect(0, G.H - 130, G.W, 130);

        const txt = '⚠ 滚筒还有 ' + Math.max(0, Math.round(gap / 10)) + ' 米';
        c.font = '900 13px system-ui, -apple-system, sans-serif';
        c.textAlign = 'center';
        c.fillStyle = 'rgba(0,0,0,.55)';
        const wdt = c.measureText(txt).width;
        c.fillStyle = 'rgba(180,32,26,' + (0.55 + 0.35 * a) + ')';
        c.beginPath();
        if (c.roundRect) c.roundRect(G.W / 2 - wdt / 2 - 12, G.H - 118, wdt + 24, 26, 13);
        else c.rect(G.W / 2 - wdt / 2 - 12, G.H - 118, wdt + 24, 26);
        c.fill();
        c.fillStyle = '#ffe7e2';
        c.fillText(txt, G.W / 2, G.H - 100);
        c.textAlign = 'left';
      }
    }

  }

  function banner(text, sub) {
    const el = $('#raidToast');
    if (!el) return;
    el.innerHTML = '<b>' + text + '</b>' + (sub ? '<span>' + sub + '</span>' : '');
    el.classList.add('show');
    if (G.toastTimer) clearTimeout(G.toastTimer);
    G.toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2000);
  }

  /* ---------------- 渲染 ---------------- */
  function render() {
    const c = G.ctx;
    if (!c) return;
    c.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
    c.clearRect(0, 0, G.W, G.H);

    c.fillStyle = '#15171b';
    c.fillRect(0, 0, G.W, G.H);

    c.save();
    if (G.shake > 0.01) {
      c.translate((Math.random() - 0.5) * 16 * G.shake, (Math.random() - 0.5) * 16 * G.shake);
    }
    drawFloor(c);
    drawGuides(c);
    drawWalls(c);
    drawMines(c);
    drawHarvester(c);
    drawActors(c);
    drawFx(c);
    c.restore();

    drawVignette(c);
    drawChaseWarn(c);
    paintHUD();
  }

  /* ---------------- 滚筒追赶提示 ---------------- */
  function drawChaseWarn(c) {
    const p = G.me;
    if (!p || G.state !== 'run') return;
    const gap = G.harvY - p.y;
    if (gap > 980) return;
    const a = clamp(1 - gap / 980, 0, 1);
    const w = 176, hgt = 28;
    const x = (G.W - w) / 2, y = G.H - 38;

    c.save();
    c.globalAlpha = 0.18 + 0.82 * a;
    c.beginPath();
    if (c.roundRect) c.roundRect(x, y, w, hgt, 15);
    else c.rect(x, y, w, hgt);
    c.fillStyle = 'rgba(32, 10, 12, .82)';
    c.fill();
    c.strokeStyle = 'rgba(255, 96, 78, ' + (0.24 + 0.5 * a) + ')';
    c.lineWidth = 1.6;
    c.stroke();

    c.fillStyle = 'rgba(255, 206, 196, .96)';
    c.font = '900 11.5px system-ui, -apple-system, sans-serif';
    c.textAlign = 'center';
    c.fillText('⚠ 滚筒还有 ' + Math.max(0, Math.round(gap / 10)) + ' 米', G.W / 2, y + 18);
    c.textAlign = 'left';
    c.restore();
  }

  /* ---------------- HUD ---------------- */
  function paintHUD() {
    const p = G.me;
    if (!p) return;

    if (elHearts) {
      let html = '';
      for (let i = 0; i < 2; i++) {
        html += '<i class="' + (i < p.hp ? '' : 'off') + '">♥</i>';
      }
      elHearts.innerHTML = html;
    }

    const prog = clamp((-p.y) / TOTAL, 0, 1);
    if (elBar) elBar.style.width = (prog * 100).toFixed(1) + '%';
    if (elStorm) {
      const hp = clamp((-G.harvY) / TOTAL, 0, 1);
      elStorm.style.left = (hp * 100).toFixed(1) + '%';
    }
    if (elTime) elTime.textContent = fmtTime(G.time);

    /* 探雷器：静止时 = 探测充能；移动时 = 附近雷的信号强度 */
    let best = 1e9;
    for (let i = 0; i < G.mines.length; i++) {
      const m = G.mines[i];
      if (m.seen || m.boom) continue;
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      if (d < best) best = d;
    }
    let sig = best < 210 ? 1 - best / 210 : 0;
    if (p.charge > 0.92) sig = Math.max(sig, 0.6 + 0.4 * p.charge);
    if (p.dead) sig = 0;

    if (elHeatFill) elHeatFill.style.width = (sig * 100).toFixed(0) + '%';
    const danger = (G.harvY - p.y) < 300;
    if (elHeat) {
      elHeat.classList.toggle('scanning', p.charge > 0.92 && !p.dead);
      elHeat.classList.toggle('overheat', danger);
    }
    if (elHeatLabel) {
      elHeatLabel.textContent = danger ? '⚠ 滚筒' : (p.charge > 0.92 ? '探测中' : '探雷器');
    }
  }

  /* ---------------- 卡片 ---------------- */
  function showCard(html) {
    const el = $('#raidCard');
    if (!el) return;
    el.classList.remove('hidden');
    el.innerHTML = '<div class="card raid-card-in">' + html + '</div>';
  }

  function hideCard() {
    const el = $('#raidCard');
    if (!el) return;
    el.classList.add('hidden');
    el.innerHTML = '';
  }

  function showStart() {
    const st = stats();
    showCard(
      '<div class="brand">' +
      '<div class="brand-badge">机械狂欢 · 今日雷区</div>' +
      '<h1>雷 区</h1>' +
      '<p class="brand-sub">俯视角。四个人各揣一台探雷器，只有站住不动才扫得清脚边的雷。<br>' +
      '后面那台带刺滚筒不等人。</p>' +
      '</div>' +
      '<div class="raid-rules">' +
      '<p><b>WASD</b> / 方向键 / 左下方向盘 移动</p>' +
      '<p><b>站住不动</b> 探雷圈才会展开，圈内的雷变成红点（队友探到的也共享）</p>' +
      '<p><b>踩雷</b> 先炸掉下半身，还能爬；再炸一次就被抬走</p>' +
      '<p><b>空格</b> / 「推」把旁边的人推开，推去踩雷也算你的本事</p>' +
      '<p><b>目标</b> 穿过三段走廊走到 EXIT，先到的人名次最高；滚筒一直在后面</p>' +
      '</div>' +
      '<button class="btn btn-primary btn-block" id="raidGo">进场</button>' +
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
      const rank = r.rank || 1;
      showCard(
        '<div class="brand">' +
        '<div class="brand-badge">通关</div>' +
        '<h1>逃出来了</h1>' +
        '<p class="brand-sub">滚筒撞在闸门上，你和队友挤在出口喘气。<br>名次：第 ' + rank + ' 个到。</p>' +
        '</div>' +
        '<div class="raid-stats">' +
        '<div><span>名次</span><b>' + rank + ' / 4</b></div>' +
        '<div><span>用时</span><b>' + r.time.toFixed(1) + 's</b></div>' +
        '<div><span>金币</span><b class="gold">+' + r.coins + ' 🪙</b></div>' +
        '</div>' +
        '<p class="tiny">今日第 ' + r.clears + ' 次通关 · 最快 ' + (st.best || r.time).toFixed(1) + ' 秒</p>' +
        '<button class="btn btn-primary btn-block" id="raidAgain">再走一遍</button>' +
        '<div class="editor-actions" style="margin-top:10px">' +
        '<button class="btn" id="raidBack2">回广场</button>' +
        '<button class="btn" id="raidShop">去商城</button></div>'
      );
    } else {
      const why = r.why === 'crush' ? '被滚筒收了' : '第二次踩雷没爬出来';
      showCard(
        '<div class="brand">' +
        '<div class="brand-badge">淘汰</div>' +
        '<h1>被抬走了</h1>' +
        '<p class="brand-sub">' + why + '。<br>雷区每天都是同一片，记住红点，下次绕开。</p>' +
        '</div>' +
        '<div class="raid-stats">' +
        '<div><span>推进</span><b>' + Math.round((r.progress || 0) * 100) + '%</b></div>' +
        '<div><span>坚持</span><b>' + r.time.toFixed(1) + 's</b></div>' +
        '<div><span>今日通关</span><b>' + (r.clears | 0) + ' 次</b></div>' +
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
        banner('第 1 段 / ' + CFG.segs, '先站住，把脚边的雷扫出来');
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

  /* ---------------- 输入 ---------------- */
  const KEYMAP = {
    w: 'up', arrowup: 'up',
    s: 'down', arrowdown: 'down',
    a: 'left', arrowleft: 'left',
    d: 'right', arrowright: 'right'
  };

  function onKeyDown(e) {
    if (!G.open) return;
    const k = e.key.toLowerCase();
    if (KEYMAP[k]) {
      e.preventDefault();
      G.keys[KEYMAP[k]] = true;
    } else if (k === ' ' || k === 'spacebar' || k === 'shift') {
      e.preventDefault();
      if (!e.repeat) shove();
    }
  }

  function onKeyUp(e) {
    if (!G.open) return;
    const k = e.key.toLowerCase();
    if (KEYMAP[k]) {
      e.preventDefault();
      G.keys[KEYMAP[k]] = false;
    }
  }

  function onBlur() {
    G.keys.up = G.keys.down = G.keys.left = G.keys.right = false;
  }

  function bindKeys() {
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    global.addEventListener('blur', onBlur);
    global.addEventListener('resize', resize);
  }

  function unbindKeys() {
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('keyup', onKeyUp);
    global.removeEventListener('blur', onBlur);
    global.removeEventListener('resize', resize);
  }

  function bindPad() {
    if (G.padBound) return;
    G.padBound = true;
    const pad = $('#raidPad');
    if (!pad) return;

    pad.querySelectorAll('button[data-k]').forEach(function (btn) {
      const k = btn.dataset.k;
      const down = function (e) {
        e.preventDefault();
        btn.classList.add('down');
        if (k === 'push') shove();
        else G.keys[k] = true;
      };
      const up = function (e) {
        if (e) e.preventDefault();
        btn.classList.remove('down');
        if (k !== 'push') G.keys[k] = false;
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
    });
  }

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
    G.raf = requestAnimationFrame(loop);
  }

  /* ---------------- 开关 ---------------- */
  function resetRun() {
    G.time = 0;
    G.state = 'idle';
    G.finishOrder = [];
    G.rank = 0;
    G.fx = [];
    G.pops = [];
    G.banner = null;
    G.result = null;
    G.cardShown = false;
    G.shake = 0;
    G.flash = 0;
    G.shoveCd = 0;
    G.segPassed = 0;
    buildField();
    resetActors();
    G.camY = G.me.y - G.viewH * 0.7;
  }

  function open() {
    if (G.open) return;
    if (!global.App || !global.App.me) return;
    const root = $('#raid');
    if (!root) return;

    cacheDom();
    G.open = true;
    root.classList.remove('hidden');
    resize();
    resetRun();
    showStart();
    bindKeys();
    bindPad();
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
    const toastEl = $('#raidToast');
    if (toastEl) toastEl.classList.remove('show');
    unbindKeys();
    G.keys.up = G.keys.down = G.keys.left = G.keys.right = false;
    G.state = 'idle';
  }

  function startRun() {
    hideCard();
    G.time = 0;
    G.finishOrder = [];
    G.rank = 0;
    G.fx = [];
    G.pops = [];
    G.result = null;
    G.cardShown = false;
    G.shake = 0;
    G.flash = 0;
    G.segPassed = 0;
    buildField();
    resetActors();
    G.camY = G.me.y - G.viewH * 0.7;
    G.state = 'run';
    banner('第 1 段 / ' + CFG.segs, '先站住，把脚边的雷扫出来');
  }

  global.MINE = {
    open: open,
    close: close,
    isOpen: function () { return G.open; },
    start: startRun,
    _state: G
  };
})(window);
