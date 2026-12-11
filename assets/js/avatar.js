/* =========================================================
   avatar.js —— 卡通小人的绘制
   局部坐标系：64 单位高，脚底在 (0,0)，向上为负
   ========================================================= */
(function (global) {
  'use strict';

  const INK = '#3d2b20';

  const SKINS = ['#ffe0c7', '#f7c9a3', '#e5aa7c', '#c98a5e', '#9a6242'];
  const HAIR_COLORS = ['#3a2b23', '#5b3a29', '#8b5a2b', '#e0b463', '#ff9db2', '#7b86d8', '#4a4a55',
    '#d9dbe6', '#a9702f', '#5f8f7a', '#e0648d'];
  const HAIR_COLOR_NAMES = ['黑', '深棕', '栗棕', '浅金', '樱花粉', '雾蓝', '烟灰', '银白', '焦糖', '松绿', '莓红'];

  /* 前 8 个免费，后面都是商城里的（价格见 shop.js） */
  const OUTFITS = [
    '#ff8fab', '#7fc8f8', '#ffd166', '#9ae6b4', '#c3a6ff', '#ffa26b', '#8ad5c8', '#f27b7b',
    '#e0453f', '#fffdf7', '#6b5bd6', '#8fe1d1', '#ffcf8a', '#3f5c8f', '#a8c66c', '#ff6f91',
    '#ffb3c1', '#90c9f9', '#f9d976', '#b7c9b0', '#8e3b52', '#b8a9d9', '#6b8cae', '#c98a5e'
  ];
  const FREE_OUTFITS = 8;

  const HAIR_NAMES = ['短发', '双马尾', '丸子头', '卷卷头', '毛寸', '高马尾', '长直发', '侧分', '双丸子'];
  const FREE_HAIR = 5;

  /* 前 6 个免费，后面是商城里的 */
  const ACC_NAMES = ['不戴', '鸭舌帽', '毛线帽', '蝴蝶结', '小花', '耳机', '圣诞帽', '墨镜', '围巾', '猫耳', '皇冠',
    '圆眼镜', '口罩', '光环', '恶魔角', '小翅膀', '花环', '星星夹'];
  const FREE_ACC = 6;

  /* 商城里衣服/配饰的显示名 */
  const OUTFIT_NAMES = ['樱花粉', '晴空蓝', '奶黄', '薄荷绿', '薰衣草', '蜜橘', '青瓷', '莓红',
    '圣诞红', '雪白', '星空紫', '薄荷汽水', '蜜桃金', '夜航蓝', '抹茶', '莓果粉',
    '蜜桃汽水', '海盐', '柠檬', '鼠尾草', '葡萄酒', '雾紫', '牛仔', '焦糖'];

  /* 衣服花纹：素色免费，其余在商城 */
  const PATTERNS = [
    { name: '素色', free: true },
    { name: '波点' }, { name: '条纹' }, { name: '星星' }, { name: '格纹' }, { name: '爱心' }
  ];
  /* 渐变：第二种颜色盖到衣服下身，配合任意衣服颜色都有不同效果 */
  const GRADS = [
    { name: '无', b: null },
    { name: '日落', b: '#ffb454' },
    { name: '海洋', b: '#6fd6ff' },
    { name: '银河', b: '#c78bff' },
    { name: '森林', b: '#8fe1a8' }
  ];
  const SHOES = [
    { name: '小皮鞋', c: '#4a352a' },
    { name: '白球鞋', c: '#f5f2ea' },
    { name: '红雨靴', c: '#e0453f' },
    { name: '拖鞋', c: '#f6bd60' },
    { name: '发光鞋', c: '#6ff2d6' },
    { name: '长筒靴', c: '#5b3a29' }
  ];
  const FREE_SHOE = 2;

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

  /* 五角星 */
  function star(c, x, y, r, inner) {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? r : inner;
      const px = x + Math.cos(a) * rad;
      const py = y + Math.sin(a) * rad;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath();
    c.fill();
  }

  /* 小爱心 */
  function heart(c, x, y, r) {
    c.beginPath();
    c.moveTo(x, y + r * 0.9);
    c.bezierCurveTo(x - r * 1.5, y - r * 0.2, x - r * 0.6, y - r * 1.3, x, y - r * 0.45);
    c.bezierCurveTo(x + r * 0.6, y - r * 1.3, x + r * 1.5, y - r * 0.2, x, y + r * 0.9);
    c.closePath();
    c.fill();
  }

  const AV = {
    SKINS, HAIR_COLORS, HAIR_COLOR_NAMES, OUTFITS, OUTFIT_NAMES, HAIR_NAMES, ACC_NAMES,
    PATTERNS, GRADS, SHOES,
    FREE_OUTFITS, FREE_ACC, FREE_HAIR, FREE_SHOE, shade, rr, hex2rgb,

    /** 每个外观字段的取值范围，服务端校验和编辑器都用它 */
    MAX: {
      skin: SKINS.length - 1,
      hair: HAIR_NAMES.length - 1,
      hairColor: HAIR_COLORS.length - 1,
      outfit: OUTFITS.length - 1,
      acc: ACC_NAMES.length - 1,
      pattern: PATTERNS.length - 1,
      shoe: SHOES.length - 1,
      grad: GRADS.length - 1
    },

    defaultLook() {
      return { skin: 0, hair: 0, hairColor: 0, outfit: 0, acc: 0, pattern: 0, shoe: 0, grad: 0 };
    },

    randInt(n) { return Math.floor(Math.random() * n); },

    /** 随便捏一个，但只用免费档位，避免白送商城货 */
    randomLook() {
      const hair = AV.randInt(FREE_HAIR);
      return {
        skin: AV.randInt(SKINS.length),
        hair: hair,
        hairColor: hair === 4 ? 0 : AV.randInt(HAIR_COLORS.length),
        outfit: AV.randInt(FREE_OUTFITS),
        acc: AV.randInt(FREE_ACC),
        pattern: AV.randInt(2) === 0 ? 0 : AV.randInt(PATTERNS.length),
        shoe: AV.randInt(FREE_SHOE),
        grad: AV.randInt(3) === 0 ? AV.randInt(GRADS.length) : 0
      };
    },

    /** 某个字段某一档的显示名 */
    labelOf(k, v) {
      if (k === 'hair') return HAIR_NAMES[v] || '';
      if (k === 'hairColor') return HAIR_COLOR_NAMES[v] || '';
      if (k === 'outfit') return OUTFIT_NAMES[v] || '';
      if (k === 'acc') return ACC_NAMES[v] || '';
      if (k === 'pattern') return (PATTERNS[v] && PATTERNS[v].name) || '';
      if (k === 'shoe') return (SHOES[v] && SHOES[v].name) || '';
      if (k === 'grad') return (GRADS[v] && GRADS[v].name) || '';
      if (k === 'skin') return '肤色 ' + (v + 1);
      return String(v);
    },

    /** 归一化补全外观数据（兼容缺字段、越界） */
    norm(look) {
      const l = Object.assign({}, AV.defaultLook(), look || {});
      const M = AV.MAX;
      for (const k in M) {
        let v = Math.round(Number(l[k]));
        if (!Number.isFinite(v) || v < 0) v = 0;
        if (v > M[k]) v = M[k];
        l[k] = v;
      }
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
      AV._drawLegs(c, swing, o.onGround, pants, look);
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
      } else if (look.hair === 5) { /* 高马尾 */
        const sway = Math.sin(performance.now() / 620) * 0.12;
        c.save();
        c.translate(1, -58);
        c.rotate(0.26 + sway);
        c.beginPath();
        c.moveTo(-4.6, 0);
        c.quadraticCurveTo(-8, 14, -3.4, 26);
        c.quadraticCurveTo(3.4, 30, 4.8, 18);
        c.quadraticCurveTo(6, 8, 4.6, 0);
        c.closePath();
        c.fillStyle = col; c.fill(); c.stroke();
        c.restore();
        c.beginPath();
        c.arc(0, -61, 5.2, 0, Math.PI * 2);
        c.fillStyle = shade(col, 0.18); c.fill(); c.stroke();
      } else if (look.hair === 6) { /* 长直发：垂到肩膀 */
        c.beginPath();
        c.moveTo(-16.4, -46);
        c.quadraticCurveTo(-19.5, -26, -17, -16);
        c.quadraticCurveTo(-8, -13.5, -6.5, -22);
        c.lineTo(-6.5, -46);
        c.closePath();
        c.fillStyle = col; c.fill(); c.stroke();
        c.beginPath();
        c.moveTo(16.4, -46);
        c.quadraticCurveTo(19.5, -26, 17, -16);
        c.quadraticCurveTo(8, -13.5, 6.5, -22);
        c.lineTo(6.5, -46);
        c.closePath();
        c.fillStyle = col; c.fill(); c.stroke();
        c.beginPath();
        c.arc(0, -46, 16.6, Math.PI * 0.92, Math.PI * 2.08);
        c.fillStyle = col; c.fill();
      } else if (look.hair === 8) { /* 双丸子 */
        [[-11, -63], [11, -63]].forEach(function (p) {
          c.beginPath();
          c.arc(p[0], p[1], 6.2, 0, Math.PI * 2);
          c.fillStyle = col; c.fill(); c.stroke();
        });
      } else {
        /* 后脑勺一点厚度 */
        c.beginPath();
        c.arc(0, -46, 16.6, Math.PI * 0.92, Math.PI * 2.08);
        c.fillStyle = col; c.fill();
      }
    },

    _drawLegs(c, swing, onGround, pants, look) {
      const shoe = SHOES[(look && look.shoe) || 0] || SHOES[0];
      const legs = onGround
        ? [[-8, swing * 0.42], [8, -swing * 0.42]]
        : [[-8, 0.5], [8, -0.32]];
      legs.forEach(function (l) {
        c.save();
        c.translate(l[0], -14);
        c.rotate(l[1]);
        AV.rr(c, -4, 0, 8, 14.5, 4);
        c.fillStyle = pants; c.fill(); c.stroke();

        /* 鞋：几种版型分别画 */
        c.save();
        c.translate(0.6, 14);
        if (shoe.name === '发光鞋') {           /* 发光鞋：底下垫一圈光 */
          c.save();
          c.globalAlpha = 0.35 + Math.sin(performance.now() / 300) * 0.12;
          c.shadowColor = '#6ff2d6';
          c.shadowBlur = 10;
          c.beginPath();
          c.ellipse(0, 0.6, 5.6, 3.6, 0, 0, Math.PI * 2);
          c.fillStyle = '#6ff2d6'; c.fill();
          c.restore();
        }
        if (shoe.name === '长筒靴') {           /* 长筒靴：往上加一截 */
          AV.rr(c, -4.6, -7, 9.2, 10, 3.4);
          c.fillStyle = shoe.c; c.fill(); c.stroke();
        }
        c.beginPath();
        c.ellipse(0, 0, 5, 3.1, 0, 0, Math.PI * 2);
        c.fillStyle = shoe.c; c.fill(); c.stroke();
        if (shoe.name === '白球鞋') {           /* 鞋带 */
          c.beginPath();
          c.moveTo(-2.4, -1.4); c.lineTo(2.4, -1.4);
          c.moveTo(-1.8, 0.4); c.lineTo(1.8, 0.4);
          c.strokeStyle = '#b8b2a6'; c.lineWidth = 1.2; c.stroke();
          c.strokeStyle = INK; c.lineWidth = 2.6;
        } else if (shoe.name === '拖鞋') {      /* 人字带 */
          c.beginPath();
          c.moveTo(-2.6, -0.6); c.lineTo(0, -2.6); c.lineTo(2.6, -0.6);
          c.strokeStyle = 'rgba(61,43,32,.7)'; c.lineWidth = 1.4; c.stroke();
          c.strokeStyle = INK; c.lineWidth = 2.6;
        } else if (shoe.name === '红雨靴') {    /* 靴口白边 */
          AV.rr(c, -4.8, -4.2, 9.6, 2.6, 1.3);
          c.fillStyle = '#fff6f2'; c.fill(); c.stroke();
        }
        c.restore();
        c.restore();
      });
    },

    /* 衣服填充：纯色，或者「上主色下渐变」 */
    _bodyFill(c, outfit, look) {
      const g = GRADS[(look && look.grad) || 0];
      if (!g || !g.b) return outfit;
      const lg = c.createLinearGradient(0, -34, 0, -11);
      lg.addColorStop(0, outfit);
      lg.addColorStop(1, g.b);
      return lg;
    },

    /* 花纹：在衣服范围内裁剪后画 */
    _drawPattern(c, look, outfit) {
      const p = (look && look.pattern) || 0;
      if (!p) return;
      c.save();
      AV.rr(c, -12.5, -33, 25, 21, 8.5);
      c.clip();
      const soft = 'rgba(255,255,255,.62)';
      const dark = 'rgba(61,43,32,.26)';
      if (p === 1) { /* 波点 */
        c.fillStyle = soft;
        for (let yy = -31; yy < -12; yy += 5.2) {
          for (let xx = -12 + ((yy / 5.2) % 2 === 0 ? 0 : 2.6); xx < 13; xx += 5.2) {
            c.beginPath(); c.arc(xx, yy, 1.35, 0, Math.PI * 2); c.fill();
          }
        }
      } else if (p === 2) { /* 条纹 */
        c.strokeStyle = soft; c.lineWidth = 2.4;
        for (let xx = -14; xx < 15; xx += 6) {
          c.beginPath(); c.moveTo(xx, -34); c.lineTo(xx + 5, -11); c.stroke();
        }
      } else if (p === 3) { /* 星星 */
        c.fillStyle = soft;
        [[-7, -28], [2, -24], [8, -30], [-3, -17], [7, -15]].forEach(function (s) {
          star(c, s[0], s[1], 2.6, 1.1);
        });
      } else if (p === 4) { /* 格纹 */
        c.strokeStyle = dark; c.lineWidth = 1.6;
        for (let xx = -12; xx < 14; xx += 5.4) { c.beginPath(); c.moveTo(xx, -34); c.lineTo(xx, -11); c.stroke(); }
        for (let yy = -32; yy < -10; yy += 5.4) { c.beginPath(); c.moveTo(-14, yy); c.lineTo(14, yy); c.stroke(); }
        c.strokeStyle = soft; c.lineWidth = 1.2;
        for (let xx = -12; xx < 14; xx += 10.8) { c.beginPath(); c.moveTo(xx + 2.7, -34); c.lineTo(xx + 2.7, -11); c.stroke(); }
      } else if (p === 5) { /* 爱心 */
        c.fillStyle = 'rgba(255,255,255,.68)';
        [[-6, -27], [3, -22], [8, -29], [-4, -16], [5, -14]].forEach(function (h) {
          heart(c, h[0], h[1], 2.1);
        });
      }
      c.restore();
    },

    _drawBody(c, outfit, look) {
      AV.rr(c, -12.5, -33, 25, 21, 8.5);
      c.fillStyle = AV._bodyFill(c, outfit, look);
      c.fill();
      AV._drawPattern(c, look, outfit);
      /* 重新描一遍边，花纹不会盖住轮廓 */
      AV.rr(c, -12.5, -33, 25, 21, 8.5);
      c.strokeStyle = INK; c.lineWidth = 2.6; c.stroke();
      /* 小口袋 / 名字纹样 */
      c.beginPath();
      c.arc(0, -25, 2.4, 0, Math.PI * 2);
      c.fillStyle = 'rgba(255,255,255,.8)'; c.fill();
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
      } else if (style === 6) {          /* 长直发：中分，两边垂下来 */
        c.quadraticCurveTo(11, -36.4, 6.6, -44.6);
        c.quadraticCurveTo(2.4, -49, 0.6, -46.4);
        c.quadraticCurveTo(-2.4, -49, -6.6, -44.6);
        c.quadraticCurveTo(-11, -36.4, -15, -45);
      } else if (style === 7) {          /* 侧分：一边厚一边薄 */
        c.quadraticCurveTo(12.4, -37.6, 8.6, -42.2);
        c.quadraticCurveTo(3, -49.4, -1.4, -45.2);
        c.quadraticCurveTo(-7.6, -38.6, -15, -45);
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
      } else if (acc === 11) { /* 圆眼镜 */
        c.strokeStyle = '#b98b52'; c.lineWidth = 2;
        [[-6.4, 0], [6.4, 0]].forEach(function (g) {
          c.beginPath(); c.arc(g[0], -45, 5.4, 0, Math.PI * 2); c.stroke();
        });
        c.beginPath(); c.moveTo(-1, -45); c.lineTo(1, -45); c.stroke();
        c.strokeStyle = INK; c.lineWidth = 2.6;
      } else if (acc === 12) { /* 口罩 */
        c.beginPath();
        c.moveTo(-9.4, -44.4);
        c.quadraticCurveTo(0, -42, 9.4, -44.4);
        c.quadraticCurveTo(9, -34.6, 0, -33.6);
        c.quadraticCurveTo(-9, -34.6, -9.4, -44.4);
        c.closePath();
        c.fillStyle = '#eef3ff'; c.fill(); c.stroke();
        c.strokeStyle = 'rgba(61,43,32,.35)'; c.lineWidth = 1.4;
        c.beginPath(); c.moveTo(-8.4, -40.4); c.lineTo(8.4, -40.4); c.stroke();
        c.beginPath(); c.moveTo(-7.6, -37.4); c.lineTo(7.6, -37.4); c.stroke();
        c.strokeStyle = INK; c.lineWidth = 2.6;
      } else if (acc === 13) { /* 光环 */
        c.save();
        c.globalAlpha = 0.85;
        c.shadowColor = '#ffe27a'; c.shadowBlur = 9;
        c.beginPath();
        c.ellipse(0, -66, 12.6, 3.6, 0, 0, Math.PI * 2);
        c.strokeStyle = '#ffd75e'; c.lineWidth = 3.2; c.stroke();
        c.restore();
        c.beginPath();
        c.ellipse(0, -66, 12.6, 3.6, 0, 0, Math.PI * 2);
        c.strokeStyle = '#fff2b0'; c.lineWidth = 1.2; c.stroke();
      } else if (acc === 14) { /* 恶魔角 */
        [[-9.6, -1], [9.6, 1]].forEach(function (p) {
          c.beginPath();
          c.moveTo(p[0] - 4.2, -57.4);
          c.quadraticCurveTo(p[0] + p[1] * 2.4, -66, p[0] + p[1] * 5.6, -70);
          c.quadraticCurveTo(p[0] + p[1] * 1.2, -63, p[0] + 4.2, -57.4);
          c.closePath();
          c.fillStyle = '#8e3b52'; c.fill(); c.stroke();
        });
      } else if (acc === 15) { /* 小翅膀 */
        [[-1, -1], [1, 1]].forEach(function (p) {
          c.save();
          c.translate(p[0] * 12.4, -29.6);
          c.scale(p[1], 1);
          c.beginPath();
          c.moveTo(0, 0);
          c.quadraticCurveTo(9, -8, 13.4, -2.4);
          c.quadraticCurveTo(10.6, 2.4, 11.4, 6.4);
          c.quadraticCurveTo(6.4, 4, 4.6, 7.4);
          c.quadraticCurveTo(2.4, 3, 0, 4.4);
          c.closePath();
          c.fillStyle = 'rgba(255,255,255,.94)'; c.fill(); c.stroke();
          c.restore();
        });
      } else if (acc === 16) { /* 花环 */
        for (let i = 0; i < 7; i++) {
          const a = Math.PI * 1.06 + (i / 6) * Math.PI * 0.88;
          const x = Math.cos(a) * 15.4;
          const y = -46 + Math.sin(a) * 15.4;
          c.beginPath();
          c.arc(x, y, 3, 0, Math.PI * 2);
          c.fillStyle = ['#ffb3c1', '#ffe27a', '#b7e4c7', '#c3a6ff'][i % 4];
          c.fill(); c.stroke();
        }
      } else if (acc === 17) { /* 星星夹 */
        c.save();
        c.translate(11.6, -56.6);
        c.rotate(-0.22);
        star(c, 0, 0, 5.2, 2.2);
        c.fillStyle = '#ffd75e'; c.fill(); c.stroke();
        c.restore();
        c.save();
        c.translate(-11, -54.4);
        c.rotate(0.3);
        star(c, 0, 0, 3.4, 1.4);
        c.fillStyle = '#ff9db2'; c.fill(); c.stroke();
        c.restore();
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
