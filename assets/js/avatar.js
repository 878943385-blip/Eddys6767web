/* =========================================================
   avatar.js —— 卡通小人的绘制
   局部坐标系：64 单位高，脚底在 (0,0)，向上为负
   ========================================================= */
(function (global) {
  'use strict';

  const INK = '#3d2b20';

  const SKINS = ['#ffe0c7', '#f7c9a3', '#e5aa7c', '#c98a5e', '#9a6242'];
  const HAIR_COLORS = ['#3a2b23', '#5b3a29', '#8b5a2b', '#e0b463', '#ff9db2', '#7b86d8', '#4a4a55'];

  /* 前 8 个是免费衣服，后 8 个是商城里的（价格见 shop.js） */
  const OUTFITS = [
    '#ff8fab', '#7fc8f8', '#ffd166', '#9ae6b4', '#c3a6ff', '#ffa26b', '#8ad5c8', '#f27b7b',
    '#e0453f', '#fffdf7', '#6b5bd6', '#8fe1d1', '#ffcf8a', '#3f5c8f', '#a8c66c', '#ff6f91'
  ];
  const FREE_OUTFITS = 8;

  const HAIR_NAMES = ['短发', '双马尾', '丸子头', '卷卷头', '毛寸'];

  /* 前 6 个免费，后面是商城里的 */
  const ACC_NAMES = ['不戴', '鸭舌帽', '毛线帽', '蝴蝶结', '小花', '耳机', '圣诞帽', '墨镜', '围巾', '猫耳', '皇冠'];
  const FREE_ACC = 6;

  /* 商城里衣服/配饰的显示名 */
  const OUTFIT_NAMES = ['樱花粉', '晴空蓝', '奶黄', '薄荷绿', '薰衣草', '蜜橘', '青瓷', '莓红',
    '圣诞红', '雪白', '星空紫', '薄荷汽水', '蜜桃金', '夜航蓝', '抹茶', '莓果粉'];

  function hex2rgb(h) {
    h = h.replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function shade(hex, amt) {
    const [r, g, b] = hex2rgb(hex);
    const f = t => Math.max(0, Math.min(255, Math.round(t + (amt > 0 ? (255 - t) * amt : t * amt))));
    return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
  }
  function rr(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  const AV = {
    SKINS, HAIR_COLORS, OUTFITS, HAIR_NAMES, ACC_NAMES, OUTFIT_NAMES,
    FREE_OUTFITS, FREE_ACC, shade, rr,

    defaultLook() {
      return { skin: 0, hair: 0, hairColor: 0, outfit: 0, acc: 0 };
    },

    randInt(n) { return Math.floor(Math.random() * n); },

    randomLook() {
      const hair = AV.randInt(HAIR_NAMES.length);
      return {
        skin: AV.randInt(SKINS.length),
        hair: hair,
        hairColor: hair === 4 ? 0 : AV.randInt(HAIR_COLORS.length),
        outfit: AV.randInt(OUTFITS.length),
        acc: AV.randInt(ACC_NAMES.length)
      };
    },

    /** 归一化补全外观数据（兼容缺字段） */
    norm(look) {
      const l = Object.assign({}, AV.defaultLook(), look || {});
      l.skin = (l.skin | 0) % SKINS.length;
      l.hair = (l.hair | 0) % HAIR_NAMES.length;
      l.hairColor = (l.hairColor | 0) % HAIR_COLORS.length;
      l.outfit = (l.outfit | 0) % OUTFITS.length;
      l.acc = (l.acc | 0) % ACC_NAMES.length;
      return l;
    },

    /* ---------------- 主绘制 ---------------- */
    /**
     * @param {CanvasRenderingContext2D} c
     * @param {object} o {x,y,w,h,look,facing,walk,onGround,blink,vy}
     */
    draw(c, o) {
      const look = AV.norm(o.look);
      const s = o.h / 64;
      const cx = o.x + o.w / 2;
      const fy = o.y + o.h;
      const facing = o.facing || 1;
      const walking = Math.abs(o.vx || 0) > 12 && o.onGround;
      const walk = walking ? (o.walk || 0) : 0;
      const swing = Math.sin(walk);
      const bob = walking ? Math.abs(Math.sin(walk)) * 1.1 : 0;

      /* 影子 */
      c.save();
      c.globalAlpha = 0.15;
      c.fillStyle = '#2b1d14';
      c.beginPath();
      c.ellipse(cx, fy + 2 * s, o.w * 0.44, 5 * s, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();

      c.save();
      c.translate(cx, fy);
      /* 跳跃时轻微拉长，落地时压扁 */
      let sy = 1, sx = 1;
      if (!o.onGround) {
        sy = 1 + Math.min(0.09, Math.abs(o.vy || 0) / 9000);
        sx = 1 - Math.min(0.07, Math.abs(o.vy || 0) / 11000);
      }
      c.scale(facing * s * sx, s * sy);
      c.translate(0, -bob);

      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.lineWidth = 2.6;
      c.strokeStyle = INK;

      const skin = SKINS[look.skin];
      const hairCol = HAIR_COLORS[look.hairColor];
      const outfit = OUTFITS[look.outfit];
      const pants = shade(outfit, -0.28);

      AV._drawBackHair(c, look, hairCol);
      AV._drawLegs(c, swing, o.onGround, pants);
      AV._drawBody(c, outfit, look);
      AV._drawArms(c, swing, o.onGround, outfit, skin, look);
      AV._drawHead(c, skin);
      AV._drawFace(c, o.blink || 0);
      AV._drawFrontHair(c, look, hairCol);
      AV._drawAcc(c, look);

      c.restore();
    },

    _drawBackHair(c, look, col) {
      if (look.hair === 1) { /* 双马尾 */
        [[-17, -44, -0.22], [17, -44, 0.22]].forEach(function (p) {
          c.save();
          c.translate(p[0], p[1]);
          c.rotate(p[2] + Math.sin(performance.now() / 700 + p[0]) * 0.05);
          c.beginPath();
          c.ellipse(0, 7, 6.2, 11.5, 0, 0, Math.PI * 2);
          c.fillStyle = col; c.fill(); c.stroke();
          c.restore();
        });
      } else if (look.hair === 2) { /* 丸子头 */
        c.beginPath();
        c.arc(0, -62, 7, 0, Math.PI * 2);
        c.fillStyle = col; c.fill(); c.stroke();
      } else if (look.hair === 3) { /* 卷卷头 */
        [[-13, -54], [13, -54], [-14, -42], [14, -42]].forEach(function (p) {
          c.beginPath();
          c.arc(p[0], p[1], 5.4, 0, Math.PI * 2);
          c.fillStyle = col; c.fill(); c.stroke();
        });
      } else {
        /* 后脑勺一点厚度 */
        c.beginPath();
        c.arc(0, -46, 16.6, Math.PI * 0.92, Math.PI * 2.08);
        c.fillStyle = col; c.fill();
      }
    },

    _drawLegs(c, swing, onGround, pants) {
      const legs = onGround
        ? [[-8, swing * 0.42], [8, -swing * 0.42]]
        : [[-8, 0.5], [8, -0.32]];
      legs.forEach(function (l) {
        c.save();
        c.translate(l[0], -14);
        c.rotate(l[1]);
        AV.rr(c, -4, 0, 8, 14.5, 4);
        c.fillStyle = pants; c.fill(); c.stroke();
        /* 鞋 */
        c.beginPath();
        c.ellipse(0.6, 14, 5, 3.1, 0, 0, Math.PI * 2);
        c.fillStyle = '#4a352a'; c.fill(); c.stroke();
        c.restore();
      });
    },

    _drawBody(c, outfit, look) {
      AV.rr(c, -12.5, -33, 25, 21, 8.5);
      c.fillStyle = outfit; c.fill(); c.stroke();
      /* 小口袋 / 名字纹样 */
      c.beginPath();
      c.arc(0, -25, 2.4, 0, Math.PI * 2);
      c.fillStyle = shade(outfit, 0.42); c.fill();
      /* 领口 */
      c.beginPath();
      c.moveTo(-5, -33); c.quadraticCurveTo(0, -29.5, 5, -33);
      c.strokeStyle = 'rgba(61,43,32,.45)'; c.lineWidth = 1.6; c.stroke();
      c.strokeStyle = INK; c.lineWidth = 2.6;
    },

    _drawArms(c, swing, onGround, outfit, skin) {
      const arms = onGround
        ? [[-11, -swing * 0.5], [11, swing * 0.5]]
        : [[-11, -0.85], [11, 0.7]];
      arms.forEach(function (a) {
        c.save();
        c.translate(a[0], -30);
        c.rotate(a[1]);
        AV.rr(c, -3.4, 0, 6.8, 12, 3.4);
        c.fillStyle = outfit; c.fill(); c.stroke();
        c.beginPath();
        c.arc(0, 12.4, 3.1, 0, Math.PI * 2);
        c.fillStyle = skin; c.fill(); c.stroke();
        c.restore();
      });
    },

    _drawHead(c, skin) {
      c.beginPath();
      c.arc(0, -46, 15.6, 0, Math.PI * 2);
      c.fillStyle = skin; c.fill(); c.stroke();
      /* 耳朵 */
      c.beginPath(); c.arc(-15.4, -44, 3, 0, Math.PI * 2);
      c.fillStyle = skin; c.fill(); c.stroke();
      c.beginPath(); c.arc(15.4, -44, 3, 0, Math.PI * 2);
      c.fillStyle = skin; c.fill(); c.stroke();
    },

    _drawFace(c, blink) {
      const ey = -45;
      /* 眼睛 */
      [-5.4, 5.4].forEach(function (ex) {
        if (blink > 0.5) {
          c.beginPath();
          c.moveTo(ex - 2.7, ey);
          c.quadraticCurveTo(ex, ey + 2.1, ex + 2.7, ey);
          c.strokeStyle = INK; c.lineWidth = 1.7; c.stroke();
        } else {
          c.beginPath();
          c.ellipse(ex, ey, 2.5, 3, 0, 0, Math.PI * 2);
          c.fillStyle = '#2b211c'; c.fill();
          c.beginPath();
          c.arc(ex - 0.8, ey - 1.1, 0.9, 0, Math.PI * 2);
          c.fillStyle = 'rgba(255,255,255,.95)'; c.fill();
        }
      });
      /* 腮红 */
      c.globalAlpha = 0.42;
      [-9, 9].forEach(function (bx) {
        c.beginPath();
        c.ellipse(bx, -39.5, 3.1, 2.1, 0, 0, Math.PI * 2);
        c.fillStyle = '#ff8fa3'; c.fill();
      });
      c.globalAlpha = 1;
      /* 嘴 */
      c.beginPath();
      c.arc(0, -39.6, 3.2, 0.16 * Math.PI, 0.84 * Math.PI);
      c.strokeStyle = '#6d4a3b'; c.lineWidth = 1.7; c.stroke();
    },

    _drawFrontHair(c, look, col) {
      c.strokeStyle = INK;
      c.lineWidth = 2.6;
      const style = look.hair;

      if (style === 4) { /* 毛寸：贴头皮的薄薄一层 */
        c.beginPath();
        c.arc(0, -46, 15.9, Math.PI * 1.02, Math.PI * 1.98);
        c.lineTo(8, -51); c.lineTo(-8, -51);
        c.closePath();
        c.fillStyle = col; c.fill(); c.stroke();
        return;
      }

      /* 帽子状覆盖 */
      c.beginPath();
      c.arc(0, -46, 16.2, Math.PI, 0);
      c.lineTo(15, -45);
      /* 刘海锯齿 */
      if (style === 3) {
        c.quadraticCurveTo(12, -38.5, 8, -41);
        c.quadraticCurveTo(4, -36.5, 0, -40);
        c.quadraticCurveTo(-4, -36.5, -8, -41);
        c.quadraticCurveTo(-12, -38.5, -15, -45);
      } else if (style === 1) {
        c.quadraticCurveTo(11, -37, 6, -42);
        c.quadraticCurveTo(2, -38, -2, -42.4);
        c.quadraticCurveTo(-8, -37.5, -15, -45);
      } else if (style === 2) {
        c.quadraticCurveTo(9, -37.5, 3, -42.6);
        c.quadraticCurveTo(-4, -37.5, -15, -45);
      } else {
        c.quadraticCurveTo(10, -38, 4, -41.6);
        c.quadraticCurveTo(-4, -37.6, -15, -45);
      }
      c.closePath();
      c.fillStyle = col; c.fill(); c.stroke();

      /* 高光 */
      c.beginPath();
      c.arc(-5.5, -54, 3.4, Math.PI * 1.05, Math.PI * 1.55);
      c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 2; c.stroke();
      c.strokeStyle = INK; c.lineWidth = 2.6;
    },

    _drawAcc(c, look) {
      const acc = look.acc;
      if (!acc) return;
      if (acc === 1) { /* 鸭舌帽 */
        c.beginPath();
        c.arc(0, -52, 15.6, Math.PI * 1.02, Math.PI * 1.98);
        c.closePath();
        c.fillStyle = '#ff7a9c'; c.fill(); c.stroke();
        AV.rr(c, 2, -54.5, 20, 5.5, 2.7);
        c.fillStyle = '#e85f83'; c.fill(); c.stroke();
        c.beginPath(); c.arc(0, -55, 2.4, 0, Math.PI * 2);
        c.fillStyle = '#ffe27a'; c.fill(); c.stroke();
      } else if (acc === 2) { /* 毛线帽 */
        c.beginPath();
        c.arc(0, -50, 16.6, Math.PI * 1.03, Math.PI * 1.97);
        c.closePath();
        c.fillStyle = '#7fc8f8'; c.fill(); c.stroke();
        AV.rr(c, -16.6, -51.5, 33.2, 6, 3);
        c.fillStyle = '#5fb2e6'; c.fill(); c.stroke();
        c.beginPath(); c.arc(0, -66.5, 4.6, 0, Math.PI * 2);
        c.fillStyle = '#fff'; c.fill(); c.stroke();
      } else if (acc === 3) { /* 蝴蝶结 */
        c.save();
        c.translate(-9, -62); c.rotate(-0.25);
        [[-6, 0], [6, 0]].forEach(function (p) {
          c.beginPath();
          c.moveTo(0, 0);
          c.quadraticCurveTo(p[0], -6, p[0], 0);
          c.quadraticCurveTo(p[0], 6, 0, 0);
          c.fillStyle = '#ffc94d'; c.fill(); c.stroke();
        });
        c.beginPath(); c.arc(0, 0, 2.2, 0, Math.PI * 2);
        c.fillStyle = '#ffb02e'; c.fill(); c.stroke();
        c.restore();
      } else if (acc === 4) { /* 小花 */
        c.save();
        c.translate(10, -60);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          c.beginPath();
          c.arc(Math.cos(a) * 3.6, Math.sin(a) * 3.6, 3, 0, Math.PI * 2);
          c.fillStyle = '#ff9db2'; c.fill(); c.stroke();
        }
        c.beginPath(); c.arc(0, 0, 2.6, 0, Math.PI * 2);
        c.fillStyle = '#ffd166'; c.fill(); c.stroke();
        c.restore();
      } else if (acc === 5) { /* 耳机 */
        c.beginPath();
        c.arc(0, -47, 17.4, Math.PI * 1.08, Math.PI * 1.92);
        c.strokeStyle = '#4a4a55'; c.lineWidth = 3.4; c.stroke();
        c.strokeStyle = INK; c.lineWidth = 2.6;
        [-15.6, 15.6].forEach(function (x) {
          AV.rr(c, x - 4.6, -50.5, 9.2, 12, 4.6);
          c.fillStyle = '#5b5b66'; c.fill(); c.stroke();
          c.beginPath(); c.arc(x, -44.5, 2.4, 0, Math.PI * 2);
          c.fillStyle = '#ff9db2'; c.fill();
        });
      } else if (acc === 6) { /* 圣诞帽 */
        c.beginPath();
        c.moveTo(-15.4, -52.5);
        c.quadraticCurveTo(-15, -70, 3, -75);
        c.quadraticCurveTo(15, -78, 19, -67);
        c.quadraticCurveTo(11, -70, 7.5, -57.5);
        c.lineTo(-15.4, -52.5);
        c.closePath();
        c.fillStyle = '#e0453f'; c.fill(); c.stroke();
        AV.rr(c, -16.6, -56.4, 33.2, 7.6, 3.8);
        c.fillStyle = '#fffdf7'; c.fill(); c.stroke();
        c.beginPath(); c.arc(19.6, -67.4, 4.7, 0, Math.PI * 2);
        c.fillStyle = '#fffdf7'; c.fill(); c.stroke();
      } else if (acc === 7) { /* 墨镜 */
        c.fillStyle = '#2f2a35';
        AV.rr(c, -12.8, -50.4, 10.6, 7.8, 3.4); c.fill(); c.stroke();
        AV.rr(c, 2.2, -50.4, 10.6, 7.8, 3.4); c.fill(); c.stroke();
        c.strokeStyle = '#2f2a35'; c.lineWidth = 2.2;
        c.beginPath(); c.moveTo(-2.2, -47.4); c.lineTo(2.2, -47.4); c.stroke();
        c.strokeStyle = INK; c.lineWidth = 2.6;
        c.globalAlpha = 0.5;
        c.fillStyle = '#fff';
        AV.rr(c, -11.2, -49.2, 3.6, 2.2, 1.1); c.fill();
        AV.rr(c, 3.8, -49.2, 3.6, 2.2, 1.1); c.fill();
        c.globalAlpha = 1;
      } else if (acc === 8) { /* 围巾 */
        c.beginPath();
        c.moveTo(5, -33);
        c.quadraticCurveTo(13, -27, 11.6, -16.5);
        c.lineTo(4.2, -17.6);
        c.quadraticCurveTo(5, -26, 1, -31);
        c.closePath();
        c.fillStyle = '#f25c56'; c.fill(); c.stroke();
        AV.rr(c, -14.6, -36.6, 29.2, 8.2, 4.1);
        c.fillStyle = '#e0453f'; c.fill(); c.stroke();
        c.strokeStyle = '#fffdf7'; c.lineWidth = 2;
        c.beginPath();
        c.moveTo(5.4, -16.6); c.lineTo(5, -12.8);
        c.moveTo(9, -16.9); c.lineTo(9.4, -13.2);
        c.stroke();
        c.strokeStyle = INK; c.lineWidth = 2.6;
      } else if (acc === 9) { /* 猫耳 */
        [[-10.5, -1], [10.5, 1]].forEach(function (p) {
          const x = p[0], dir = p[1];
          c.beginPath();
          c.moveTo(x - 6.8, -58.4);
          c.lineTo(x + dir * 1.8, -71);
          c.lineTo(x + 6.8, -58.4);
          c.closePath();
          c.fillStyle = '#5b4b45'; c.fill(); c.stroke();
          c.beginPath();
          c.moveTo(x - 3.4, -59.6);
          c.lineTo(x + dir * 1, -66.6);
          c.lineTo(x + 3.4, -59.6);
          c.closePath();
          c.fillStyle = '#ff9db2'; c.fill();
        });
      } else if (acc === 10) { /* 皇冠 */
        c.beginPath();
        c.moveTo(-12, -56);
        c.lineTo(-12, -64);
        c.lineTo(-6.4, -59.2);
        c.lineTo(0, -69);
        c.lineTo(6.4, -59.2);
        c.lineTo(12, -64);
        c.lineTo(12, -56);
        c.closePath();
        c.fillStyle = '#ffcf5c'; c.fill(); c.stroke();
        [[-7.6, -58], [0, -61.2], [7.6, -58]].forEach(function (p, i) {
          c.beginPath(); c.arc(p[0], p[1], 1.8, 0, Math.PI * 2);
          c.fillStyle = ['#ff6f91', '#8fe1d1', '#7fc8f8'][i]; c.fill();
        });
      }
    },

    /* ---------------- 气泡 ---------------- */
    /**
     * 在角色头顶画说话气泡
     * @param {object} o {x,y,maxW,fade}
     */
    bubble(c, text, cx, topY, opts) {
      opts = opts || {};
      const maxW = opts.maxW || 190;
      const padX = 10, padY = 7, lh = 17, fs = 13;
      c.save();
      c.font = '700 ' + fs + 'px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
      const lines = wrapText(c, text, maxW - padX * 2);
      let w = 0;
      lines.forEach(function (l) { w = Math.max(w, c.measureText(l).width); });
      const bw = Math.min(maxW, w + padX * 2);
      const bh = lines.length * lh + padY * 2 - 3;
      let bx = cx - bw / 2;
      bx = Math.max(6, Math.min(opts.screenW ? opts.screenW - bw - 6 : bx, bx));
      /* below = 气泡挂在锚点下方（人物太靠上时用），尾巴朝上 */
      const by = opts.below ? topY + 9 : topY - bh - 10;

      c.globalAlpha = opts.fade == null ? 1 : opts.fade;

      /* 小尾巴 */
      c.beginPath();
      if (opts.below) {
        c.moveTo(cx - 6, by + 1);
        c.lineTo(cx + 1, by - 9);
        c.lineTo(cx + 7, by + 1);
      } else {
        c.moveTo(cx - 6, by + bh - 1);
        c.lineTo(cx + 1, by + bh + 9);
        c.lineTo(cx + 7, by + bh - 1);
      }
      c.closePath();
      c.fillStyle = '#fff'; c.fill();
      c.strokeStyle = INK; c.lineWidth = 2.2; c.stroke();

      AV.rr(c, bx, by, bw, bh, 12);
      c.fillStyle = '#fff'; c.fill();
      c.strokeStyle = INK; c.lineWidth = 2.2; c.stroke();

      c.fillStyle = '#3d2b20';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      lines.forEach(function (l, i) {
        c.fillText(l, bx + bw / 2, by + padY + lh * i + lh / 2 - 1);
      });
      c.restore();
    },

    /** 头顶名牌 */
    nameTag(c, name, cx, topY, color) {
      c.save();
      c.font = '800 11px -apple-system, "PingFang SC", sans-serif';
      const w = Math.min(150, c.measureText(name).width + 16);
      AV.rr(c, cx - w / 2, topY - 17, w, 16, 8);
      c.fillStyle = color || 'rgba(61,43,32,.72)';
      c.fill();
      c.fillStyle = '#fff';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(name, cx, topY - 8.6, w - 10);
      c.restore();
    }
  };

  /* 中文按字断行，英文按词 */
  function wrapText(c, text, maxW) {
    const out = [];
    let line = '';
    const chars = String(text).split('');
    for (let i = 0; i < chars.length; i++) {
      const test = line + chars[i];
      if (c.measureText(test).width > maxW && line) {
        out.push(line);
        line = chars[i];
      } else {
        line = test;
      }
    }
    if (line) out.push(line);
    return out.slice(0, 4);
  }

  AV.wrapText = wrapText;
  global.AV = AV;
})(window);
