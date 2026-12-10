/* =========================================================
   shop.js —— 金币钱包 + 小木屋商城
   钱包结构：{ coins, owned: ['outfit:9', 'acc:6'], lastClaim: 'YYYY-MM-DD' }
   存在账号里（本机模式存 localStorage 的账号记录，服务器模式存数据库）
   ========================================================= */
(function (global) {
  'use strict';

  const AV = global.AV;
  const $ = (s) => document.querySelector(s);

  const DAILY = 15;          /* 每天能领的金币 */
  const WELCOME = 20;        /* 新账号见面礼 */

  const ITEMS = [
    { k: 'outfit', v: 8, name: '圣诞红', price: 25, tag: '节日限定', desc: '和圣诞老人同款的红' },
    { k: 'outfit', v: 9, name: '雪白', price: 30, tag: '冬天', desc: '踩在雪里也不显脏' },
    { k: 'outfit', v: 10, name: '星空紫', price: 35, tag: '', desc: '像夜里的小披风' },
    { k: 'outfit', v: 11, name: '薄荷汽水', price: 30, tag: '', desc: '凉凉的夏天色' },
    { k: 'outfit', v: 12, name: '蜜桃金', price: 40, tag: '热门', desc: '傍晚的光落在身上' },
    { k: 'outfit', v: 13, name: '夜航蓝', price: 45, tag: '', desc: '深一点，稳重一点' },
    { k: 'outfit', v: 14, name: '抹茶', price: 40, tag: '', desc: '安静的颜色' },
    { k: 'outfit', v: 15, name: '莓果粉', price: 50, tag: '热门', desc: '甜甜的，很上镜' },

    { k: 'acc', v: 6, name: '圣诞帽', price: 55, tag: '限定', desc: '走到哪儿都是节日' },
    { k: 'acc', v: 7, name: '墨镜', price: 40, tag: '', desc: '谁都不许看出我在发呆' },
    { k: 'acc', v: 8, name: '红围巾', price: 35, tag: '', desc: '冬天最实用的一件' },
    { k: 'acc', v: 9, name: '猫耳', price: 60, tag: '热门', desc: '走路会一动一动' },
    { k: 'acc', v: 10, name: '小皇冠', price: 80, tag: '稀有', desc: '广场上最亮的那颗头' }
  ];

  function today() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  const SHOP = {
    items: ITEMS,
    DAILY: DAILY,
    WELCOME: WELCOME,
    wallet: { coins: 0, owned: [], lastClaim: '' },
    hooks: {},

    /* ---------- 钱包 ---------- */
    norm(w) {
      const out = { coins: 0, owned: [], lastClaim: '' };
      if (w && typeof w === 'object') {
        out.coins = Math.max(0, Math.min(99999, Number(w.coins) | 0));
        out.owned = Array.isArray(w.owned) ? w.owned.filter(function (k) { return typeof k === 'string'; }).slice(0, 200) : [];
        out.lastClaim = typeof w.lastClaim === 'string' ? w.lastClaim : '';
      }
      return out;
    },

    load(w) {
      const had = w && typeof w === 'object' && Number(w.coins) >= 0;
      this.wallet = this.norm(w);
      if (!had) {
        this.wallet.coins = WELCOME;   /* 第一次进来送一点见面礼，能马上买一件 */
      }
      this.paintChip();
      this.render();
      if (!had) this.save();
      return this.wallet;
    },

    coins() { return this.wallet.coins; },
    priceOf(k, v) {
      for (let i = 0; i < ITEMS.length; i++) {
        if (ITEMS[i].k === k && ITEMS[i].v === v) return ITEMS[i].price;
      }
      return 0;
    },
    itemOf(k, v) {
      for (let i = 0; i < ITEMS.length; i++) if (ITEMS[i].k === k && ITEMS[i].v === v) return ITEMS[i];
      return null;
    },
    owns(k, v) {
      if (k !== 'outfit' && k !== 'acc') return true;   /* 发型、肤色、发色都免费 */
      if (k === 'outfit' && v < AV.FREE_OUTFITS) return true;
      if (k === 'acc' && v < AV.FREE_ACC) return true;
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
      return { ok: true, msg: '买到了「' + item.name + '」，已经穿上' };
    },

    equip(k, v) {
      if (this.hooks.onEquip) this.hooks.onEquip(k, v);
    },

    /* ---------- 界面 ---------- */
    open() {
      this.render();
      this.paintChip();
      $('#shop').classList.remove('hidden');
    },
    close() {
      $('#shop').classList.add('hidden');
    },

    render() {
      const body = $('#shopBody');
      if (!body) return;
      const groups = [
        { k: 'outfit', label: '衣服', tip: '换一件，整个人都不一样' },
        { k: 'acc', label: '配饰', tip: '帽子、墨镜、猫耳…' }
      ];
      const me = global.App && global.App.me;
      const cur = me ? AV.norm(me.look) : AV.defaultLook();

      body.innerHTML = groups.map(function (g) {
        const cards = ITEMS.filter(function (it) { return it.k === g.k; }).map(function (it) {
          const owned = SHOP.owns(it.k, it.v);
          const wearing = cur[it.k] === it.v;
          const locked = !owned;
          return '<div class="goods' + (wearing ? ' wearing' : '') + '" data-k="' + it.k + '" data-v="' + it.v + '">' +
            '<canvas class="goods-cv" width="120" height="140" data-k="' + it.k + '" data-v="' + it.v + '"></canvas>' +
            (it.tag ? '<span class="goods-tag">' + it.tag + '</span>' : '') +
            '<div class="goods-name">' + it.name + '</div>' +
            '<div class="goods-desc">' + it.desc + '</div>' +
            '<div class="goods-foot">' +
            (locked
              ? '<span class="goods-price">🪙 ' + it.price + '</span>'
              : '<span class="goods-price owned">已拥有</span>') +
            '<button class="btn btn-tiny' + (wearing ? ' ghost' : ' btn-primary') + '" data-act="' +
            (locked ? 'buy' : (wearing ? 'idle' : 'wear')) + '">' +
            (wearing ? '穿着中' : (locked ? '购买' : '穿上')) + '</button>' +
            '</div></div>';
        }).join('');
        return '<div class="shop-group"><div class="shop-group-head"><b>' + g.label + '</b><span class="tiny">' + g.tip + '</span></div>' +
          '<div class="goods-grid">' + cards + '</div></div>';
      }).join('');

      /* 画每个商品的预览小人 */
      body.querySelectorAll('.goods-cv').forEach(function (cv) {
        const k = cv.dataset.k;
        const v = parseInt(cv.dataset.v, 10);
        const look = { skin: 0, hair: 4, hairColor: 1, outfit: 1, acc: 0 };
        if (k === 'outfit') { look.outfit = v; look.acc = 0; }
        else { look.outfit = 0; look.acc = v; }
        const ctx = cv.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cv.width, cv.height);
        AV.draw(ctx, {
          x: 26, y: 26, w: 68, h: 104, look: look,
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
        const owned = SHOP.owns(k, v);
        if (owned) {
          if (k === 'outfit' && v < AV.FREE_OUTFITS) SHOP.equip(k, v);
          else if (k === 'acc' && v < AV.FREE_ACC) SHOP.equip(k, v);
          else SHOP.equip(k, v);
          SHOP.render();
          if (SHOP.hooks.onToast) SHOP.hooks.onToast('已换上「' + it.name + '」');
          return;
        }
        const r = SHOP.buy(it);
        if (SHOP.hooks.onToast) SHOP.hooks.onToast(r.msg);
        SHOP.render();
      });
    }
  };

  global.SHOP = SHOP;
})(window);
