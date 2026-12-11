/* =========================================================
   shop.js —— 金币钱包 + 小木屋商城（分品类）
   钱包结构：{ coins, owned: ['outfit:9', 'hair:5'], lastClaim: 'YYYY-MM-DD' }
   外形字段：hair / hairColor / outfit / grad / pattern / shoe / acc / skin
   存在账号里（本机模式存 localStorage 的账号记录，服务器模式存数据库）
   ========================================================= */
(function (global) {
  'use strict';

  const AV = global.AV;
  const $ = (s) => document.querySelector(s);

  const DAILY = 15;          /* 每天能领的金币 */
  const WELCOME = 20;        /* 新账号见面礼 */

  /* ---------------- 商品价格 / 文案 ---------------- */
  const PRICE = {
    hair: { 5: 45, 6: 55, 7: 40, 8: 60 },
    hairColor: { 7: 35, 8: 35, 9: 40, 10: 45 },
    outfit: {
      8: 25, 9: 30, 10: 35, 11: 30, 12: 40, 13: 45, 14: 40, 15: 50,
      16: 45, 17: 45, 18: 40, 19: 40, 20: 55, 21: 50, 22: 45, 23: 50
    },
    grad: { 1: 60, 2: 60, 3: 80, 4: 65 },
    pattern: { 1: 30, 2: 30, 3: 45, 4: 35, 5: 50 },
    shoe: { 2: 40, 3: 25, 4: 90, 5: 55 },
    acc: { 6: 55, 7: 40, 8: 35, 9: 60, 10: 80, 11: 35, 12: 30, 13: 100, 14: 70, 15: 110, 16: 65, 17: 45 }
  };

  const DESC = {
    'hair:5': '跑起来会左右甩',
    'hair:6': '安安静静垂到肩膀',
    'hair:7': '有点大人的样子',
    'hair:8': '圆圆的两个，很显脸小',
    'hairColor:7': '夜里也看得清',
    'hairColor:8': '晒过太阳的棕色',
    'hairColor:9': '夏天树荫的绿',
    'hairColor:10': '甜一点的红',
    'outfit:8': '和圣诞老人同款的红',
    'outfit:9': '踩在雪里也不显脏',
    'outfit:10': '像夜里的小披风',
    'outfit:11': '凉凉的夏天色',
    'outfit:12': '傍晚的光落在身上',
    'outfit:13': '深一点，稳重一点',
    'outfit:14': '安静的颜色',
    'outfit:15': '甜甜的，很上镜',
    'outfit:16': '汽水味的一件',
    'outfit:17': '被海风吹过',
    'outfit:18': '亮得刚刚好',
    'outfit:19': '不挑人的绿',
    'outfit:20': '一杯深色的酒',
    'outfit:21': '雾里的紫',
    'outfit:22': '耐脏，随便坐',
    'outfit:23': '像焦糖一样暖',
    'grad:1': '上身主色慢慢变成橘',
    'grad:2': '像从水面浮上来',
    'grad:3': '下半身淌着紫色',
    'grad:4': '越往下越绿',
    'pattern:1': '小白点，很轻快',
    'pattern:2': '斜条纹，显瘦',
    'pattern:3': '身上撒了星星',
    'pattern:4': '格纹，规规矩矩',
    'pattern:5': '小小的爱心',
    'shoe:2': '踩水最好玩',
    'shoe:3': '在家门口穿的',
    'shoe:4': '走一步亮一下',
    'shoe:5': '到膝盖的长筒',
    'acc:6': '走到哪儿都是节日',
    'acc:7': '谁都不许看出我在发呆',
    'acc:8': '冬天最实用的一件',
    'acc:9': '走路会一动一动',
    'acc:10': '广场上最亮的那颗头',
    'acc:11': '看起来很有学问',
    'acc:12': '不想说话的时候',
    'acc:13': '头顶一圈金光',
    'acc:14': '小小地坏一点',
    'acc:15': '背后会轻轻扇',
    'acc:16': '像从花田里走回来',
    'acc:17': '头发上闪一下'
  };

  const TAG = {
    'hair:5': '热门', 'hair:8': '热门',
    'hairColor:7': '稀有',
    'outfit:12': '热门', 'outfit:15': '热门', 'outfit:20': '稀有',
    'grad:3': '稀有', 'grad:1': '热门',
    'pattern:3': '热门',
    'shoe:4': '稀有',
    'acc:6': '限定', 'acc:9': '热门', 'acc:10': '稀有', 'acc:13': '稀有', 'acc:15': '限定'
  };

  /* 各品类免费档位（0 ~ free-1 不用买） */
  function freeOf(k) {
    const M = {
      hair: AV.FREE_HAIR, hairColor: 7, outfit: AV.FREE_OUTFITS,
      acc: AV.FREE_ACC, pattern: 1, shoe: AV.FREE_SHOE, grad: 1, skin: AV.SKINS.length
    };
    return M[k] == null ? 0 : M[k];
  }

  const GROUPS = [
    { k: 'hair', label: '发型', tip: '换个发型，整个人都不一样' },
    { k: 'hairColor', label: '发色', tip: '染一染，气色就变了' },
    { k: 'outfit', label: '衣服颜色', tip: '主色，配渐变和花纹更好看' },
    { k: 'grad', label: '渐变', tip: '衣服下半身过渡成另一种颜色' },
    { k: 'pattern', label: '花纹', tip: '波点、条纹、星星…' },
    { k: 'shoe', label: '鞋子', tip: '跑起来看脚下' },
    { k: 'acc', label: '配饰', tip: '帽子、眼镜、光环…' }
  ];

  /* 把 AV 的原始数组 + 价格表拼成商品清单 */
  function buildItems() {
    const out = [];
    GROUPS.forEach(function (g) {
      const k = g.k;
      const max = AV.MAX[k];
      const free = freeOf(k);
      for (let v = 0; v <= max; v++) {
        const key = k + ':' + v;
        const price = (PRICE[k] && PRICE[k][v]) || 0;
        if (v < free || !price) continue;          /* 免费的、或者没定价的不进商城 */
        out.push({
          k: k, v: v,
          name: AV.labelOf(k, v),
          price: price,
          tag: TAG[key] || '',
          desc: DESC[key] || ''
        });
      }
    });
    return out;
  }

  function today() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  const SHOP = {
    DAILY: DAILY,
    WELCOME: WELCOME,
    GROUPS: GROUPS,
    items: [],
    wallet: { coins: 0, owned: [], lastClaim: '' },
    hooks: {},

    /* ---------- 钱包 ---------- */
    norm(w) {
      const out = { coins: 0, owned: [], lastClaim: '' };
      if (w && typeof w === 'object') {
        out.coins = Math.max(0, Math.min(999999, Number(w.coins) | 0));
        out.owned = Array.isArray(w.owned) ? w.owned.filter(function (k) { return typeof k === 'string'; }).slice(0, 400) : [];
        out.lastClaim = typeof w.lastClaim === 'string' ? w.lastClaim : '';
      }
      return out;
    },

    load(w) {
      const had = w && typeof w === 'object' && Number(w.coins) >= 0;
      this.wallet = this.norm(w);
      if (typeof w === 'string') {   /* 服务器偶尔回字符串 */
        try { this.wallet = this.norm(JSON.parse(w)); } catch (e) {}
      }
      if (!had) {
        this.wallet.coins = WELCOME;   /* 第一次进来送一点见面礼，能马上买一件 */
      }
      this.paintChip();
      this.render();
      if (!had) this.save();
      return this.wallet;
    },

    /* 后台改了金币/物品，同步到本机，不用重登 */
    applyRemote(w) {
      if (!w || typeof w !== 'object') return false;
      const next = this.norm(w);
      const before = JSON.stringify([this.wallet.coins, this.wallet.owned]);
      const after = JSON.stringify([next.coins, next.owned]);
      if (before === after) return false;
      const gained = next.coins - this.wallet.coins;
      next.lastClaim = next.lastClaim || this.wallet.lastClaim;
      this.wallet = next;
      this.paintChip();
      this.render();
      if (this.hooks.onRemote) this.hooks.onRemote(gained, next);
      return true;
    },

    coins() { return this.wallet.coins; },

    priceOf(k, v) {
      for (let i = 0; i < this.items.length; i++) {
        if (this.items[i].k === k && this.items[i].v === v) return this.items[i].price;
      }
      return 0;
    },
    itemOf(k, v) {
      for (let i = 0; i < this.items.length; i++) if (this.items[i].k === k && this.items[i].v === v) return this.items[i];
      return null;
    },
    groupOf(k) {
      for (let i = 0; i < GROUPS.length; i++) if (GROUPS[i].k === k) return GROUPS[i];
      return null;
    },
    itemsOf(k) {
      return this.items.filter(function (it) { return it.k === k; });
    },
    owns(k, v) {
      if (v < freeOf(k)) return true;                   /* 免费档位 */
      if (!this.priceOf(k, v)) return true;             /* 没在卖的，就当有 */
      return this.wallet.owned.indexOf(k + ':' + v) !== -1;
    },

    save() {
      if (this.hooks.onSave) this.hooks.onSave(this.wallet);
    },

    paintChip() {
      const el = $('#coinChip');
      if (el) el.textContent = '🪙 ' + this.wallet.coins;
      const sc = $('#shopCoins');
      if (sc) sc.textContent = '🪙 ' + this.wallet.coins;
    },

    /* ---------- 每日金币 ---------- */
    canClaimToday() {
      return this.wallet.lastClaim !== today();
    },

    claim() {
      if (!this.canClaimToday()) {
        return { ok: false, reason: 'done', got: 0, msg: '今天已经领过啦，明天再来吧' };
      }
      this.wallet.coins += DAILY;
      this.wallet.lastClaim = today();
      this.save();
      this.paintChip();
      this.render();
      return { ok: true, got: DAILY, msg: '领到 ' + DAILY + ' 枚金币！去商城看看吧' };
    },

    /* ---------- 买 / 穿 ---------- */
    buy(item) {
      if (!item) return { ok: false, msg: '没这件东西' };
      const key = item.k + ':' + item.v;
      if (this.wallet.owned.indexOf(key) !== -1) return { ok: false, msg: '你已经有了' };
      if (this.wallet.coins < item.price) {
        return { ok: false, msg: '还差 ' + (item.price - this.wallet.coins) + ' 金币，明天再找圣诞老人' };
      }
      this.wallet.coins -= item.price;
      this.wallet.owned.push(key);
      this.save();
      this.paintChip();
      this.equip(item.k, item.v);
      this.render();
      return { ok: true, msg: '买到了「' + item.name + '」，已经换上' };
    },

    equip(k, v) {
      if (this.hooks.onEquip) this.hooks.onEquip(k, v);
    },

    /* ---------- 界面 ---------- */
    open(silent) {
      this.render();
      this.paintChip();
      const el = $('#shop');
      if (el) el.classList.remove('hidden');
      if (!silent) {
        const body = $('#shopBody');
        if (body) body.scrollTop = 0;
      }
    },
    close() {
      const el = $('#shop');
      if (el) el.classList.add('hidden');
    },

    render() {
      const body = $('#shopBody');
      if (!body) return;
      const me = global.App && global.App.me;
      const cur = me ? AV.norm(me.look) : AV.defaultLook();

      const preview = {
        skin: 1, hair: 0, hairColor: 1, outfit: 2, acc: 0, pattern: 0, shoe: 1, grad: 0
      };

      body.innerHTML = GROUPS.map(function (g) {
        const list = SHOP.itemsOf(g.k);
        if (!list.length) return '';
        const cards = list.map(function (it) {
          const owned = SHOP.owns(it.k, it.v);
          const wearing = cur[it.k] === it.v;
          const locked = !owned;
          const look = Object.assign({}, preview);
          look[it.k] = it.v;
          if (it.k === 'hair') look.hairColor = 1;
          return '<div class="goods' + (wearing ? ' wearing' : '') +
            (it.k === 'hair' || it.k === 'acc' ? ' tall' : '') +
            '" data-k="' + it.k + '" data-v="' + it.v + '" data-look="' + encodeURIComponent(JSON.stringify(look)) + '">' +
            '<canvas class="goods-cv" width="120" height="140"></canvas>' +
            (it.tag ? '<span class="goods-tag">' + it.tag + '</span>' : '') +
            '<div class="goods-name">' + it.name + '</div>' +
            '<div class="goods-desc">' + it.desc + '</div>' +
            '<div class="goods-foot">' +
            (locked
              ? '<span class="goods-price">🪙 ' + it.price + '</span>'
              : '<span class="goods-price owned">已拥有</span>') +
            '<button class="btn btn-tiny' + (wearing ? ' ghost' : ' btn-primary') + '" data-act="' +
            (locked ? 'buy' : (wearing ? 'idle' : 'wear')) + '">' +
            (wearing ? '穿着中' : (locked ? '购买' : '换上')) + '</button>' +
            '</div></div>';
        }).join('');
        return '<div class="shop-group"><div class="shop-group-head"><b>' + g.label + '</b><span class="tiny">' + g.tip + '</span></div>' +
          '<div class="goods-grid">' + cards + '</div></div>';
      }).join('');

      /* 画每个商品的预览小人 */
      body.querySelectorAll('.goods').forEach(function (card) {
        const cv = card.querySelector('.goods-cv');
        if (!cv) return;
        let look = preview;
        try { look = JSON.parse(decodeURIComponent(card.dataset.look)); } catch (e) {}
        const ctx = cv.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cv.width, cv.height);
        AV.draw(ctx, {
          x: 26, y: 22, w: 68, h: 108, look: look,
          facing: 1, onGround: true, vx: 0, vy: 0, walk: 0, blink: 0
        });
      });
    },

    bindButtons() {
      const body = $('#shopBody');
      if (!body) return;
      body.addEventListener('click', function (e) {
        const card = e.target.closest('.goods');
        if (!card) return;
        const k = card.dataset.k;
        const v = parseInt(card.dataset.v, 10);
        const it = SHOP.itemOf(k, v);
        if (SHOP.owns(k, v)) {
          SHOP.equip(k, v);
          SHOP.render();
          if (SHOP.hooks.onToast) SHOP.hooks.onToast('已换上「' + (it ? it.name : AV.labelOf(k, v)) + '」');
          return;
        }
        const r = SHOP.buy(it);
        if (SHOP.hooks.onToast) SHOP.hooks.onToast(r.msg);
        SHOP.render();
      });
    }
  };

  SHOP.items = buildItems();
  global.SHOP = SHOP;
})(window);
