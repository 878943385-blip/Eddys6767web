/* =========================================================
   scenery.js —— 四季场景、平台、跑酷道具、粒子
   整个场景固定在一屏内，摄像机不动
   ========================================================= */
(function (global) {
  'use strict';

  const INK = '#3d2b20';

  const PALETTES = {
    spring: {
      key: 'spring', name: '春天', emoji: '🌸',
      sky: ['#fff7fa', '#ffe8f1', '#e6f7f0'],
      sun: '#fff2b8', sunEdge: '#edcf74', sunGlow: 'rgba(255,236,150,.55)',
      hillFar: '#c9e8cd', hillNear: '#a6dcb3',
      ground: '#a9de9b', groundTop: '#8ed07f', tuft: '#79c26d',
      trunk: '#a97c5a', leaf: ['#ffb8cf', '#ff9dbb', '#ffd5e4'], bush: '#8ecf9e',
      cloud: 'rgba(255,255,255,.92)', accent: '#ff86ac'
    },
    summer: {
      key: 'summer', name: '夏天', emoji: '☀️',
      sky: ['#d7f1ff', '#b8e5ff', '#e9f9ee'],
      sun: '#ffe27a', sunEdge: '#eec253', sunGlow: 'rgba(255,220,90,.55)',
      hillFar: '#a9ddb9', hillNear: '#80c895',
      ground: '#94d584', groundTop: '#77c268', tuft: '#68b95c',
      trunk: '#9c6b4a', leaf: ['#5cc478', '#3fae60', '#82dc96'], bush: '#5fbf7d',
      cloud: 'rgba(255,255,255,.95)', accent: '#3fae60'
    },
    autumn: {
      key: 'autumn', name: '秋天', emoji: '🍂',
      sky: ['#fff4e5', '#ffe2c3', '#ffeed6'],
      sun: '#ffd08a', sunEdge: '#e0a860', sunGlow: 'rgba(255,190,110,.5)',
      hillFar: '#e9c79c', hillNear: '#d4a878',
      ground: '#dcb87e', groundTop: '#c8a266', tuft: '#b8935a',
      trunk: '#8f6444', leaf: ['#f2a24e', '#e2713d', '#f7c26a'], bush: '#9fae76',
      cloud: 'rgba(255,252,246,.92)', accent: '#e2713d'
    },
    winter: {
      key: 'winter', name: '冬天', emoji: '❄️',
      sky: ['#e6f3ff', '#cadff1', '#f4fbff'],
      sun: '#f6fbff', sunEdge: '#a7c0d6', sunGlow: 'rgba(205,232,255,.75)',
      hillFar: '#cddff0', hillNear: '#aecbe4',
      ground: '#f2f8ff', groundTop: '#dbeaf8', tuft: '#c2d8ec',
      trunk: '#7d685c', leaf: ['#8fb394', '#7aa383', '#b6d0bb'], bush: '#c2d8ec',
      cloud: 'rgba(255,255,255,.96)', accent: '#8fb8dc'
    }
  };

  const ORDER = ['spring', 'summer', 'autumn', 'winter'];

  function monthSeason() {
    const m = new Date().getMonth() + 1;
    if (m >= 3 && m <= 5) return 'spring';
    if (m >= 6 && m <= 8) return 'summer';
    if (m >= 9 && m <= 11) return 'autumn';
    return 'winter';
  }

  /* ---------------- 布局 ---------------- */
  const PLATFORM_DEF = [
    { x: 0.050, w: 0.140, off: 112, type: 'plank' },
    { x: 0.255, w: 0.105, off: 208, type: 'plank' },
    { x: 0.405, w: 0.090, off: 298, type: 'bounce' },
    { x: 0.555, w: 0.115, off: 240, type: 'plank' },
    { x: 0.725, w: 0.150, off: 320, type: 'plank' },
    { x: 0.600, w: 0.078, off: 400, type: 'block' },
    { x: 0.455, w: 0.290, off: 470, type: 'cloud' }   /* 最顶端：圣诞老人待的云台 */
  ];

  function layout(W, H) {
    const k = Math.max(0.72, Math.min(1.35, H / 800));
    const groundY = Math.round(H * 0.845);
    const platforms = PLATFORM_DEF.map(function (d, i) {
      const w = Math.round(d.w * W);
      const h = Math.round((d.type === 'block' ? 30 : 15) * k);
      return {
        id: i,
        x: Math.round(d.x * W),
        y: Math.round(groundY - d.off * k - h),
        w: w, h: h,
        type: d.type,
        pop: 0, flash: 0
      };
    });
    return {
      W: W, H: H, k: k, groundY: groundY, platforms: platforms,
      clouds: [
        { x: W * 0.10, y: H * 0.13, s: 1.0, sp: 5 },
        { x: W * 0.55, y: H * 0.09, s: 0.75, sp: 3.2 },
        { x: W * 0.85, y: H * 0.20, s: 0.9, sp: 4.1 }
      ],
      trees: [
        { x: W * 0.115, s: 1.25 },
        { x: W * 0.420, s: 1.0 },
        { x: W * 0.868, s: 0.95 }
      ],
      bench: { x: W * 0.035 },
      lamp: { x: W * 0.685 },
      sign: { x: W * 0.255 },
      bushes: [
        { x: W * 0.205, s: 0.85 },
        { x: W * 0.340, s: 0.7 },
        { x: W * 0.600, s: 0.95 },
        { x: W * 0.750, s: 0.72 }
      ]
    };
  }

  /* ---------------- 背景 ---------------- */
  function drawSky(c, L, pal) {
    const g = c.createLinearGradient(0, 0, 0, L.groundY);
    g.addColorStop(0, pal.sky[0]);
    g.addColorStop(0.55, pal.sky[1]);
    g.addColorStop(1, pal.sky[2]);
    c.fillStyle = g;
    c.fillRect(0, 0, L.W, L.H);
  }

  function drawSun(c, L, pal, t) {
    const x = L.W * 0.700, y = L.H * 0.195, r = 33 * L.k;
    const g = c.createRadialGradient(x, y, r * 0.4, x, y, r * 4.2);
    g.addColorStop(0, pal.sunGlow);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, r * 4.2, 0, Math.PI * 2); c.fill();

    c.fillStyle = pal.sun;
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = pal.sunEdge || 'rgba(61,43,32,.28)';
    c.lineWidth = 2.2;
    c.stroke();
    /* 慢慢转的光线 */
    c.save();
    c.translate(x, y);
    c.rotate(t * 0.05);
    c.strokeStyle = 'rgba(255,255,255,.55)';
    c.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      c.beginPath();
      c.moveTo(Math.cos(a) * (r + 6), Math.sin(a) * (r + 6));
      c.lineTo(Math.cos(a) * (r + 15), Math.sin(a) * (r + 15));
      c.stroke();
    }
    c.restore();
  }

  function drawClouds(c, L, pal, t) {
    c.save();
    c.fillStyle = pal.cloud;
    L.clouds.forEach(function (cl) {
      let x = (cl.x + t * cl.sp) % (L.W + 260) - 130;
      const y = cl.y, s = cl.s * L.k;
      c.beginPath();
      c.arc(x, y, 24 * s, 0, Math.PI * 2);
      c.arc(x + 26 * s, y - 10 * s, 20 * s, 0, Math.PI * 2);
      c.arc(x + 52 * s, y + 2 * s, 17 * s, 0, Math.PI * 2);
      c.arc(x + 28 * s, y + 12 * s, 20 * s, 0, Math.PI * 2);
      c.fill();
    });
    c.restore();
  }

  function hill(c, L, color, base, amp, freq, phase) {
    c.beginPath();
    c.moveTo(-20, L.groundY + 30);
    for (let x = -20; x <= L.W + 20; x += 8) {
      const u = x / L.W;
      const y = base
        - Math.sin(u * Math.PI * freq + phase) * amp
        - Math.sin(u * Math.PI * freq * 2.7 + phase * 1.7) * amp * 0.32;
      c.lineTo(x, y);
    }
    c.lineTo(L.W + 20, L.groundY + 30);
    c.closePath();
    c.fillStyle = color;
    c.fill();
    c.strokeStyle = 'rgba(61,43,32,.13)';
    c.lineWidth = 2;
    c.stroke();
  }

  function drawHills(c, L, pal) {
    hill(c, L, pal.hillFar, L.groundY - 78 * L.k, 34 * L.k, 2.1, 0.6);
    /* 远山上一排小树，增加层次 */
    c.save();
    c.fillStyle = 'rgba(255,255,255,.35)';
    for (let i = 0; i < 14; i++) {
      const x = (i / 14) * L.W + 18;
      const y = L.groundY - 78 * L.k - Math.sin((x / L.W) * Math.PI * 2.1 + 0.6) * 34 * L.k - 4;
      c.beginPath();
      c.arc(x, y, 5 * L.k, Math.PI, 0);
      c.fill();
    }
    c.restore();
    hill(c, L, pal.hillNear, L.groundY - 38 * L.k, 20 * L.k, 3.3, 2.2);
  }

  function drawGround(c, L, pal) {
    const gy = L.groundY;
    c.fillStyle = pal.ground;
    c.fillRect(0, gy, L.W, L.H - gy);
    /* 草皮亮边 */
    c.fillStyle = pal.groundTop;
    c.beginPath();
    c.moveTo(0, gy + 10 * L.k);
    c.lineTo(L.W, gy + 10 * L.k);
    c.lineTo(L.W, gy + 2 * L.k);
    for (let x = L.W; x >= 0; x -= 18) {
      c.quadraticCurveTo(x - 9, gy - 3 * L.k, x - 18, gy + 2 * L.k);
    }
    c.closePath();
    c.fill();
    /* 土里的小石子和短纹路（很克制，不然会像尺子刻线） */
    c.fillStyle = 'rgba(61,43,32,.08)';
    for (let i = 0; i < 22; i++) {
      const px = (i * 137.5) % L.W;
      const py = gy + 20 * L.k + ((i * 53) % Math.max(20, (L.H - gy) * 0.7));
      c.beginPath();
      c.ellipse(px, py, (2 + (i % 3)) * L.k, 1.4 * L.k, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.strokeStyle = 'rgba(61,43,32,.10)';
    c.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const y = gy + 30 * L.k + i * 22 * L.k;
      if (y > L.H - 6) break;
      const sx = (i * 173) % (L.W * 0.6);
      c.beginPath();
      c.moveTo(sx, y);
      c.quadraticCurveTo(sx + 22 * L.k, y - 2, sx + 44 * L.k, y);
      c.stroke();
    }
    /* 小草 */
    c.strokeStyle = pal.tuft;
    c.lineWidth = 2.4;
    for (let i = 0; i < Math.floor(L.W / 46); i++) {
      const x = (i * 46 + (i % 3) * 11) % L.W;
      const h = (6 + (i % 4) * 2) * L.k;
      c.beginPath();
      c.moveTo(x, gy + 2);
      c.quadraticCurveTo(x + 2, gy - h * 0.7, x + 4, gy - h);
      c.stroke();
    }
    c.strokeStyle = INK;
    c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(0, gy);
    c.lineTo(L.W, gy);
    c.stroke();
  }

  function drawTree(c, x, s, pal, groundY, k, t) {
    const base = groundY + 4;
    const th = 54 * s * k;          /* 树干高 */
    const tw = 15 * s * k;
    c.save();

    /* 树下阴影 */
    c.globalAlpha = 0.10;
    c.fillStyle = '#2b1d14';
    c.beginPath();
    c.ellipse(x, base, 30 * s * k, 7 * s * k, 0, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;

    /* 上窄下宽的树干 */
    c.beginPath();
    c.moveTo(x - tw * 0.8, base);
    c.quadraticCurveTo(x - tw * 0.55, base - th * 0.62, x - tw * 0.3, base - th);
    c.lineTo(x + tw * 0.3, base - th);
    c.quadraticCurveTo(x + tw * 0.55, base - th * 0.62, x + tw * 0.8, base);
    c.closePath();
    c.fillStyle = pal.trunk;
    c.fill();
    c.strokeStyle = INK; c.lineWidth = 2.4; c.stroke();

    const cy = base - th - 14 * s * k;

    if (pal.key === 'winter') {
      /* 雪树：淡蓝白的团子 + 枝头积雪，缩小后也看得清 */
      c.strokeStyle = pal.trunk;
      c.lineCap = 'round';
      c.lineWidth = 4.2 * s * k;
      [-1, 1].forEach(function (dir) {
        c.beginPath();
        c.moveTo(x, base - th * 0.62);
        c.lineTo(x + dir * 32 * s * k, base - th * 0.95);
        c.stroke();
      });
      const r0 = 24 * s * k;
      const blobs = [[-19, 5, 0.92], [19, 5, 0.92], [0, -12, 1.06], [0, 16, 0.9], [-9, -22, 0.72]];
      blobs.forEach(function (p, i) {
        c.beginPath();
        c.arc(x + p[0] * s * k, cy + p[1] * s * k, r0 * p[2], 0, Math.PI * 2);
        c.fillStyle = pal.leaf[i % pal.leaf.length];
        c.fill();
        c.strokeStyle = 'rgba(61,43,32,.55)'; c.lineWidth = 2.0; c.stroke();
      });
      /* 积雪 */
      c.fillStyle = 'rgba(255,255,255,.92)';
      c.beginPath();
      c.arc(x - 10 * s * k, cy - 20 * s * k, 9 * s * k, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.ellipse(x + 6 * s * k, cy - 8 * s * k, 8 * s * k, 5 * s * k, 0, 0, Math.PI * 2);
      c.fill();
    } else {
      /* 团子状树冠 */
      const r = 24 * s * k;
      const blobs = [[-19, 5, 0, 0.92], [19, 5, 1, 0.92], [0, -12, 2, 1.08], [0, 16, 0, 0.9], [-8, -22, 1, 0.72]];
      blobs.forEach(function (p, i) {
        c.beginPath();
        c.arc(x + p[0] * s * k, cy + p[1] * s * k, r * p[3], 0, Math.PI * 2);
        c.fillStyle = pal.leaf[p[2] % pal.leaf.length];
        c.fill();
        c.strokeStyle = INK; c.lineWidth = 2.2; c.stroke();
      });
      /* 高光 */
      c.fillStyle = 'rgba(255,255,255,.42)';
      c.beginPath();
      c.arc(x - 11 * s * k, cy - 17 * s * k, 8 * s * k, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  /* 灌木丛 */
  function drawBush(c, x, s, pal, groundY, k) {
    const base = groundY + 2, r = 13 * s * k;
    c.save();
    c.fillStyle = 'rgba(43,29,20,.10)';
    c.beginPath();
    c.ellipse(x, base, 24 * s * k, 5 * s * k, 0, 0, Math.PI * 2);
    c.fill();

    const blobs = [[-13, 0, 0.8], [13, 0, 0.8], [0, -4, 1.0], [-5, -12, 0.7], [7, -13, 0.66]];
    blobs.forEach(function (p, i) {
      c.beginPath();
      c.arc(x + p[0] * s * k, base + p[1] * s * k - r * 0.8, r * p[2], 0, Math.PI * 2);
      c.fillStyle = i % 2 ? AV.shade(pal.bush, -0.18) : pal.bush;
      c.fill();
      c.strokeStyle = INK; c.lineWidth = 2.2; c.stroke();
    });
    /* 顶部高光，看起来更像灌木 */
    c.fillStyle = 'rgba(255,255,255,.38)';
    c.beginPath();
    c.ellipse(x - 5 * s * k, base - 17 * s * k, 7 * s * k, 4 * s * k, -0.3, 0, Math.PI * 2);
    c.fill();
    /* 冬天顶上压一层雪 */
    if (pal.key === 'winter') {
      c.fillStyle = '#fff';
      c.beginPath();
      c.ellipse(x - 3 * s * k, base - 14 * s * k, 10 * s * k, 5 * s * k, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  function drawBench(c, L, pal) {
    const x = L.bench.x, gy = L.groundY, k = L.k, s = 1.1;
    c.save();
    const w = 54 * s * k, h = 8 * s * k;
    c.fillStyle = '#c68b5b';
    c.strokeStyle = INK; c.lineWidth = 2.4;
    c.beginPath();
    c.roundRect ? c.roundRect(x, gy - 26 * k, w, h, 3) : c.rect(x, gy - 26 * k, w, h);
    c.fill(); c.stroke();
    c.beginPath();
    c.roundRect ? c.roundRect(x, gy - 46 * k, w, h * 0.8, 3) : c.rect(x, gy - 46 * k, w, h * 0.8);
    c.fill(); c.stroke();
    /* 腿 */
    [x + 6, x + w - 12].forEach(function (lx) {
      c.beginPath();
      c.roundRect ? c.roundRect(lx, gy - 26 * k, 6 * k, 26 * k, 2) : c.rect(lx, gy - 26 * k, 6 * k, 26 * k);
      c.fillStyle = '#a97c5a'; c.fill(); c.stroke();
    });
    c.restore();
  }

  function drawLamp(c, L, pal, t) {
    const x = L.lamp.x, gy = L.groundY, k = L.k;
    c.save();
    c.strokeStyle = INK; c.lineWidth = 2.4;
    c.fillStyle = '#6e5c50';
    c.beginPath();
    c.roundRect ? c.roundRect(x - 2.5 * k, gy - 96 * k, 5 * k, 96 * k, 2.5) : c.rect(x - 2.5 * k, gy - 96 * k, 5 * k, 96 * k);
    c.fill(); c.stroke();
    /* 灯罩 */
    c.beginPath();
    c.moveTo(x - 13 * k, gy - 96 * k);
    c.lineTo(x + 13 * k, gy - 96 * k);
    c.lineTo(x + 9 * k, gy - 114 * k);
    c.lineTo(x - 9 * k, gy - 114 * k);
    c.closePath();
    c.fillStyle = '#ffd97a'; c.fill(); c.stroke();
    c.globalAlpha = 0.55 + Math.sin(t * 2) * 0.06;
    const g = c.createRadialGradient(x, gy - 102 * k, 2, x, gy - 102 * k, 46 * k);
    g.addColorStop(0, 'rgba(255,220,130,.55)');
    g.addColorStop(1, 'rgba(255,220,130,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(x, gy - 102 * k, 46 * k, 0, Math.PI * 2); c.fill();
    c.restore();
  }

  function drawSign(c, L, pal) {
    const x = L.sign.x, gy = L.groundY, k = L.k;
    c.save();
    c.strokeStyle = INK; c.lineWidth = 2.6;
    c.fillStyle = '#c68b5b';
    c.beginPath();
    c.roundRect ? c.roundRect(x - 3 * k, gy - 46 * k, 6 * k, 46 * k, 2) : c.rect(x - 3 * k, gy - 46 * k, 6 * k, 46 * k);
    c.fill(); c.stroke();
    /* 木牌 */
    c.beginPath();
    c.roundRect ? c.roundRect(x - 46 * k, gy - 76 * k, 92 * k, 32 * k, 6) : c.rect(x - 46 * k, gy - 76 * k, 92 * k, 32 * k);
    c.fillStyle = '#e8b57c'; c.fill(); c.stroke();
    c.fillStyle = INK;
    c.font = '800 ' + Math.round(14 * k) + 'px -apple-system, "PingFang SC", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('6767 小广场', x, gy - 59 * k);
    c.restore();
  }

  function drawFlag(c, L, pal, t) {
    const x = L.W - 34 * L.k, gy = L.groundY, k = L.k;
    const topY = gy - 150 * k;
    c.save();
    c.strokeStyle = INK; c.lineWidth = 2.6;
    c.beginPath(); c.moveTo(x, gy); c.lineTo(x, topY); c.stroke();
    c.fillStyle = pal.accent;
    c.beginPath();
    c.moveTo(x, topY);
    for (let i = 0; i <= 10; i++) {
      const u = i / 10;
      c.lineTo(x + u * 46 * k, topY + Math.sin(t * 3 + u * 4) * 5 * k + u * 2);
    }
    for (let i = 10; i >= 0; i--) {
      const u = i / 10;
      c.lineTo(x + u * 46 * k, topY + 26 * k + Math.sin(t * 3 + u * 4) * 5 * k + u * 2);
    }
    c.closePath();
    c.fill(); c.stroke();
    c.restore();
  }

  /* ---------------- 平台 ---------------- */
  function drawPlatforms(c, L, pal, dt) {
    L.platforms.forEach(function (p) {
      if (p.pop > 0) p.pop = Math.max(0, p.pop - dt * 2.2);
      if (p.flash > 0) p.flash = Math.max(0, p.flash - dt * 2.5);

      const squash = 1 + Math.sin(p.pop * Math.PI) * 0.16;
      const ox = p.x + p.w / 2, oy = p.y + p.h;
      c.save();
      c.translate(ox, oy);
      c.scale(2 - squash, squash);
      c.translate(-ox, -oy);
      c.strokeStyle = INK;
      c.lineWidth = 2.4;

      if (p.type === 'block') {
        /* ? 砖块 */
        c.fillStyle = '#ffd166';
        c.beginPath();
        c.roundRect ? c.roundRect(p.x, p.y, p.w, p.h, 7) : c.rect(p.x, p.y, p.w, p.h);
        c.fill(); c.stroke();
        c.fillStyle = 'rgba(255,255,255,.45)';
        c.beginPath();
        c.roundRect ? c.roundRect(p.x + 4, p.y + 4, p.w - 8, p.h * 0.3, 4) : c.rect(p.x + 4, p.y + 4, p.w - 8, p.h * 0.3);
        c.fill();
        c.fillStyle = '#8a5b1f';
        c.font = '900 ' + Math.round(p.h * 0.72) + 'px -apple-system, sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('?', p.x + p.w / 2, p.y + p.h * 0.54);
        /* 四角铆钉 */
        c.fillStyle = '#e0a83b';
        [[6, 6], [p.w - 6, 6], [6, p.h - 6], [p.w - 6, p.h - 6]].forEach(function (d) {
          c.beginPath(); c.arc(p.x + d[0], p.y + d[1], 2.2, 0, Math.PI * 2); c.fill();
        });
      } else if (p.type === 'bounce') {
        /* 弹跳板 */
        c.fillStyle = '#b8e07a';
        c.beginPath();
        c.roundRect ? c.roundRect(p.x, p.y, p.w, p.h, 6) : c.rect(p.x, p.y, p.w, p.h);
        c.fill(); c.stroke();
        c.fillStyle = '#7fc94f';
        c.beginPath();
        c.roundRect ? c.roundRect(p.x + 4, p.y + p.h * 0.55, p.w - 8, p.h * 0.34, 4) : c.rect(p.x + 4, p.y + p.h * 0.55, p.w - 8, p.h * 0.34);
        c.fill();
        /* 小弹簧 */
        c.strokeStyle = '#6b5230';
        c.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          const sx = p.x + 8 + i * (p.w - 16) / 2;
          c.beginPath();
          for (let j = 0; j <= 4; j++) {
            c.lineTo(sx + (j % 2 ? 3 : -3), p.y + p.h * 0.55 + (j / 4) * p.h * 0.3);
          }
          c.stroke();
        }
        c.fillStyle = 'rgba(255,255,255,.85)';
        c.font = '900 ' + Math.round(p.h * 0.7) + 'px -apple-system, sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('↑', p.x + p.w / 2, p.y + p.h * 0.42);
        if (p.flash > 0) {
          c.globalAlpha = p.flash * 0.6;
          c.fillStyle = '#fff';
          c.beginPath();
          c.roundRect ? c.roundRect(p.x - 3, p.y - 3, p.w + 6, p.h + 6, 8) : c.rect(p.x - 3, p.y - 3, p.w + 6, p.h + 6);
          c.fill();
          c.globalAlpha = 1;
        }
      } else if (p.type === 'cloud') {
        /* 云端台：一团软绵绵的云，圣诞老人站这儿 */
        const H2 = p.h * 1.75;
        c.beginPath();
        c.moveTo(p.x, p.y + H2 * 0.6);
        c.bezierCurveTo(p.x - p.w * 0.02, p.y + H2 * 0.08, p.x + p.w * 0.09, p.y - H2 * 0.02, p.x + p.w * 0.19, p.y + H2 * 0.16);
        c.bezierCurveTo(p.x + p.w * 0.23, p.y - H2 * 0.3, p.x + p.w * 0.42, p.y - H2 * 0.32, p.x + p.w * 0.47, p.y + H2 * 0.12);
        c.bezierCurveTo(p.x + p.w * 0.53, p.y - H2 * 0.24, p.x + p.w * 0.70, p.y - H2 * 0.22, p.x + p.w * 0.75, p.y + H2 * 0.16);
        c.bezierCurveTo(p.x + p.w * 0.86, p.y + H2 * 0.0, p.x + p.w, p.y + H2 * 0.18, p.x + p.w, p.y + H2 * 0.58);
        c.quadraticCurveTo(p.x + p.w * 0.55, p.y + H2 * 1.02, p.x, p.y + H2 * 0.6);
        c.closePath();
        c.fillStyle = '#ffffff';
        c.fill(); c.stroke();
        /* 云底一点冷调阴影 */
        c.globalAlpha = 0.55;
        c.fillStyle = '#cfe4f6';
        c.beginPath();
        c.ellipse(p.x + p.w * 0.5, p.y + H2 * 0.72, p.w * 0.40, H2 * 0.20, 0, 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 1;
      } else {
        /* 木板 */
        c.fillStyle = '#e5b884';
        c.beginPath();
        c.roundRect ? c.roundRect(p.x, p.y, p.w, p.h, 6) : c.rect(p.x, p.y, p.w, p.h);
        c.fill(); c.stroke();
        /* 草皮 */
        c.fillStyle = pal.groundTop;
        c.beginPath();
        c.roundRect ? c.roundRect(p.x, p.y, p.w, p.h * 0.5, 6) : c.rect(p.x, p.y, p.w, p.h * 0.5);
        c.fill();
        /* 木纹 */
        c.strokeStyle = 'rgba(61,43,32,.28)';
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(p.x + 6, p.y + p.h * 0.76);
        c.lineTo(p.x + p.w - 6, p.y + p.h * 0.76);
        c.stroke();
      }
      c.restore();
    });
  }

  /* ---------------- 粒子 ---------------- */
  const P = { list: [], seed: false, season: null };

  function makeParticle(L, pal, seedOnly) {
    const s = (pal && pal.key) || 'spring';
    const x = Math.random() * L.W;
    const y = seedOnly ? Math.random() * L.H : -20;
    if (s === 'spring') {
      return { t: 'petal', x: x, y: y, vx: (Math.random() - 0.5) * 18, vy: 22 + Math.random() * 26, r: 4 + Math.random() * 3, a: Math.random() * 6.28, spin: (Math.random() - 0.5) * 2.4, col: Math.random() < 0.5 ? '#ffc2d4' : '#ffd9e5' };
    }
    if (s === 'summer') {
      return { t: 'firefly', x: x, y: seedOnly ? Math.random() * L.groundY : -10, vx: (Math.random() - 0.5) * 12, vy: 8 + Math.random() * 14, r: 2 + Math.random() * 1.6, a: Math.random() * 6.28, ph: Math.random() * 6.28 };
    }
    if (s === 'autumn') {
      return { t: 'leaf', x: x, y: y, vx: (Math.random() - 0.5) * 26, vy: 30 + Math.random() * 28, r: 5 + Math.random() * 3, a: Math.random() * 6.28, spin: (Math.random() - 0.5) * 3, col: ['#e2713d', '#f2a24e', '#c9463b', '#f7c26a'][Math.floor(Math.random() * 4)] };
    }
    return { t: 'snow', x: x, y: y, vx: (Math.random() - 0.5) * 14, vy: 26 + Math.random() * 34, r: 1.6 + Math.random() * 2.6, ph: Math.random() * 6.28 };
  }

  function resetParticles(L, pal) {
    P.list.length = 0;
    P.season = pal.key;
    const n = pal.key === 'summer' ? 26 : 46;
    for (let i = 0; i < n; i++) P.list.push(makeParticle(L, pal, true));
  }

  function updateParticles(L, pal, dt) {
    if (P.season !== pal.key) resetParticles(L, pal);
    const cap = 120;
    for (let i = P.list.length - 1; i >= 0; i--) {
      const p = P.list[i];
      p.a += (p.spin || 0) * dt;
      p.x += p.vx * dt + Math.sin(p.a * 1.7) * 8 * dt;
      p.y += p.vy * dt;
      if (p.y > L.groundY + 6) {
        P.list.splice(i, 1);
      }
    }
    const target = pal.key === 'summer' ? 26 : 46;
    while (P.list.length < target && P.list.length < cap) {
      P.list.push(makeParticle(L, pal, false));
    }
  }

  function drawParticles(c, L, pal, t) {
    P.list.forEach(function (p) {
      if (p.t === 'petal') {
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.a);
        c.fillStyle = p.col;
        c.beginPath();
        c.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
      } else if (p.t === 'leaf') {
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.a);
        c.fillStyle = p.col;
        c.beginPath();
        c.moveTo(0, -p.r);
        c.quadraticCurveTo(p.r, 0, 0, p.r);
        c.quadraticCurveTo(-p.r, 0, 0, -p.r);
        c.fill();
        c.restore();
      } else if (p.t === 'snow') {
        c.fillStyle = 'rgba(255,255,255,.95)';
        c.beginPath();
        c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        c.fill();
      } else if (p.t === 'firefly') {
        const tw = 0.35 + Math.abs(Math.sin(t * 1.8 + p.ph)) * 0.65;
        c.save();
        c.globalAlpha = tw;
        const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 5);
        g.addColorStop(0, 'rgba(255,248,180,.95)');
        g.addColorStop(1, 'rgba(255,248,180,0)');
        c.fillStyle = g;
        c.beginPath(); c.arc(p.x, p.y, p.r * 5, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#fffbe0';
        c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill();
        c.restore();
      } else if (p.t === 'spark') {
        c.save();
        c.globalAlpha = Math.max(0, p.life);
        c.fillStyle = p.col;
        c.translate(p.x, p.y);
        c.rotate(p.a);
        c.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r);
        c.restore();
      }
    });
  }

  function burst(x, y, n) {
    const cols = ['#ff7a9c', '#ffd166', '#7fc8f8', '#9ae6b4', '#c3a6ff'];
    for (let i = 0; i < (n || 16); i++) {
      P.list.push({
        t: 'spark',
        x: x, y: y,
        vx: (Math.random() - 0.5) * 320,
        vy: -120 - Math.random() * 220,
        r: 2.5 + Math.random() * 2.5,
        a: Math.random() * 6.28,
        spin: (Math.random() - 0.5) * 8,
        life: 1,
        col: cols[Math.floor(Math.random() * cols.length)]
      });
    }
  }

  /* 礼花额外吃重力、逐渐淡出 */
  function updateParticles2(L, pal, dt) {
    updateParticles(L, pal, dt);
    for (let i = P.list.length - 1; i >= 0; i--) {
      const p = P.list[i];
      if (p.t !== 'spark') continue;
      p.vy += 1000 * dt;
      p.life -= dt * 0.75;
      if (p.life <= 0 || p.y > L.groundY) P.list.splice(i, 1);
    }
  }

  /* ---------------- 对外 ---------------- */
  const SC = {
    PALETTES: PALETTES, ORDER: ORDER, monthSeason: monthSeason, layout: layout,
    particles: P, burst: burst, resetParticles: resetParticles,
    updateParticles: updateParticles2,

    draw(c, L, pal, t, dt) {
      drawSky(c, L, pal);
      drawSun(c, L, pal, t);
      drawClouds(c, L, pal, t);
      drawHills(c, L, pal);
      drawGround(c, L, pal);
      L.bushes.forEach(function (b) { drawBush(c, b.x, b.s, pal, L.groundY, L.k); });
      L.trees.forEach(function (tr) { drawTree(c, tr.x, tr.s, pal, L.groundY, L.k, t); });
      drawBench(c, L, pal);
      drawLamp(c, L, pal, t);
      drawSign(c, L, pal);
      drawFlag(c, L, pal, t);
      drawPlatforms(c, L, pal, dt);
    },

    drawFX(c, L, pal, t) {
      drawParticles(c, L, pal, t);
    }
  };

  global.SC = SC;
})(window);
