/* =========================================================
   app.js —— 启动、登录、形象编辑、输入、主循环
   ========================================================= */
(function () {
  'use strict';

  const A = window.Actors;
  const $ = (s) => document.querySelector(s);

  const QUICK = ['你好呀', '一起跳！', '这里真好玩', '改天见'];

  const App = {
    canvas: null, ctx: null, DPR: 1, W: 0, H: 0, L: null,
    season: 'spring', seasonMode: 'auto', pal: null,
    me: null, remotes: new Map(),
    running: false, t: 0, lastDt: 0.016,
    account: null
  };

  const keys = { left: false, right: false };
  let jumpQueued = false;
  let netAcc = 0, blockCool = 0, hudAcc = 0;
  let santaSayT = 0, santaSayText = '';

  /* ---------------- 小工具 ---------------- */
  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function isTyping() {
    const el = document.activeElement;
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
  }

  /* ---------------- 账号（真后端） ---------------- */
  const PASS_MIN = 4;

  /* ---------------- 画布 ---------------- */
  function resize() {
    const c = App.canvas;
    App.DPR = Math.min(2.5, window.devicePixelRatio || 1);
    App.W = Math.max(320, Math.floor(window.innerWidth));
    App.H = Math.max(360, Math.floor(window.innerHeight));
    c.width = Math.floor(App.W * App.DPR);
    c.height = Math.floor(App.H * App.DPR);
    c.style.width = App.W + 'px';
    c.style.height = App.H + 'px';
    App.ctx.setTransform(App.DPR, 0, 0, App.DPR, 0, 0);
    App.L = SC.layout(App.W, App.H);

    if (App.me) App.me.resize(App.L);
    App.remotes.forEach((r) => r.resize(App.L));
    if (window.NPC && NPC.santa) NPC.resize(App.L);
    else if (window.NPC) NPC.create(App.L);
    if (App.pal) SC.resetParticles(App.L, App.pal);
  }

  /* ---------------- 季节 ---------------- */
  function setSeason(key, mode) {
    App.season = key;
    if (mode) App.seasonMode = mode;
    App.pal = SC.PALETTES[key];
    const chip = $('#seasonChip');
    if (chip) {
      chip.textContent = (App.seasonMode === 'auto' ? '自动 · ' : '') + App.pal.emoji + ' ' + App.pal.name;
    }
    if (App.L) SC.resetParticles(App.L, App.pal);
  }

  function cycleSeason() {
    const idx = SC.ORDER.indexOf(App.season);
    if (App.seasonMode === 'auto') {
      setSeason(SC.ORDER[(idx + 1) % 4], 'manual');
    } else if (idx === 3) {
      setSeason(SC.monthSeason(), 'auto');
      toast('跟随真实季节');
    } else {
      setSeason(SC.ORDER[idx + 1], 'manual');
    }
    toast(App.pal.emoji + ' ' + App.pal.name + (App.seasonMode === 'auto' ? '（自动）' : ''));
  }

  /* ---------------- 形象编辑 ---------------- */
  let editLook = null;
  let editCb = null;

  function buildOptions() {
    const box = $('#options');
    const rows = [
      { key: 'hair', label: '发型', kind: 'pill', arr: AV.HAIR_NAMES },
      { key: 'hairColor', label: '发色', kind: 'color', arr: AV.HAIR_COLORS },
      { key: 'skin', label: '肤色', kind: 'color', arr: AV.SKINS },
      { key: 'outfit', label: '衣服', kind: 'color', arr: AV.OUTFITS },
      { key: 'pattern', label: '花纹', kind: 'pill', arr: AV.PATTERNS },
      { key: 'grad', label: '渐变', kind: 'pill', arr: AV.GRADS },
      { key: 'shoe', label: '鞋子', kind: 'pill', arr: AV.SHOES },
      { key: 'acc', label: '配饰', kind: 'pill', arr: AV.ACC_NAMES, wrap: true }
    ];
    box.innerHTML = rows.map(function (r) {
      const items = r.arr.map(function (v, i) {
        const locked = window.SHOP ? !SHOP.owns(r.key, i) : false;
        const price = (window.SHOP && locked) ? SHOP.priceOf(r.key, i) : 0;
        const name = AV.labelOf(r.key, i);
        if (r.kind === 'color') {
          const color = typeof v === 'string' ? v : null;
          return '<button class="swatch' + (locked ? ' locked' : '') + '" data-k="' + r.key + '" data-v="' + i +
            '"' + (color ? ' style="background:' + color + '"' : '') +
            ' title="' + name + (price ? '（🪙 ' + price + '）' : '') + '"></button>';
        }
        return '<button class="pill' + (locked ? ' locked' : '') + '" data-k="' + r.key + '" data-v="' + i + '">' +
          name + (locked && price ? ' 🔒' : '') + '</button>';
      }).join('');
      return '<div class="opt-row"><b>' + r.label + '</b><div class="opt-items">' + items + '</div></div>';
    }).join('');

    box.querySelectorAll('button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const k = btn.dataset.k;
        const v = parseInt(btn.dataset.v, 10);
        if (window.SHOP && !SHOP.owns(k, v)) {
          toast('这个还没买，去商城看看');
          SHOP.open();
          return;
        }
        editLook[k] = v;
        markOptions();
      });
    });
    markOptions();
  }

  function markOptions() {
    $('#options').querySelectorAll('button').forEach(function (btn) {
      const on = String(editLook[btn.dataset.k]) === btn.dataset.v;
      btn.dataset.on = on ? '1' : '0';
    });
  }

  function startPreview() {
    const pc = $('#preview');
    const pctx = pc.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    pc.width = 200 * dpr;
    pc.height = 240 * dpr;
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    function tick() {
      if ($('#editor').classList.contains('hidden')) return;
      pctx.clearRect(0, 0, 200, 240);
      /* 站台 */
      pctx.fillStyle = '#ffe6ee';
      pctx.beginPath();
      pctx.ellipse(100, 212, 56, 12, 0, 0, Math.PI * 2);
      pctx.fill();
      AV.draw(pctx, {
        x: 55, y: 62, w: 90, h: 150, look: editLook,
        facing: 1, onGround: true, vx: 0, vy: 0, walk: 0, blink: 0
      });
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function openEditor(look, cb) {
    editLook = AV.norm(look);
    editCb = cb || null;
    $('#previewName').textContent = App.me ? App.me.name : (($('#nickInput').value || '').trim() || '你');
    buildOptions();
    $('#editor').classList.remove('hidden');
    startPreview();
  }

  function saveLookToAccount(look) {
    if (!App.account) return;
    App.account.look = look;
    if (window.API) API.saveLook(look).catch(function () {});
  }

  /* ---------------- 进入广场 ---------------- */
  function enter(acc, opts) {
    opts = opts || {};
    App.account = acc;
    const look = AV.norm(acc.look);

    App.me = new A.Actor({ id: NET.id, name: acc.name, look: look, isLocal: true, kind: 'me' });
    App.me.place(App.L, 0.3 + Math.random() * 0.4);

    App.remotes.clear();

    /* 云台上的圣诞老人 */
    if (window.NPC && App.L) NPC.create(App.L);

    /* 钱包与商城 */
    if (window.SHOP) {
      SHOP.hooks = {
        onSave: function (w) {
          if (App.account) App.account.wallet = w;
          API.saveWallet(w).catch(function () {});
        },
        onEquip: function (k, v) {
          if (!App.me) return;
          const next = AV.norm(App.me.look);
          next[k] = v;
          App.me.look = next;
          saveLookToAccount(next);
          NET.sendLook(next);
        },
        onRemote: function (gained) {
          if (gained > 0) toast('🪙 管理员送了 ' + gained + ' 枚金币');
          else if (gained < 0) toast('管理员调整了金币：' + gained);
          else toast('管理员送了新东西，去商城看看');
        },
        onToast: toast
      };
      SHOP.load(acc.wallet);
    }

    $('#login').classList.add('hidden');
    $('#editor').classList.add('hidden');
    $('#hud').classList.remove('hidden');

    if (!App.running) {
      App.running = true;
      netAcc = 0;
    }

    const ok = NET.init({ name: acc.name, look: look });

    NET.on('pos', function (m) {
      const r = ensureRemote(m);
      r.applyRemote(m.x, m.y, m.vx, m.facing, m.g);
      r.name = m.name || r.name;
      if (m.look) r.look = AV.norm(m.look);
      r.lastSeen = Date.now();
    });
    NET.on('chat', function (m) {
      /* 只让真实在场的人的头上有气泡 */
      let r = null;
      App.remotes.forEach(function (x) { if (x.name === m.name) r = x; });
      if (r) r.say(m.text, 6);
    });
    NET.on('mylook', function (look) {
      if (!App.me) return;
      const l = AV.norm(look);
      if (JSON.stringify(l) !== JSON.stringify(App.me.look)) App.me.look = l;
    });
    NET.on('offline', function () {
      toast('连不上服务器，正在重试…');
    });
    NET.on('lost', function () {
      toast('登录状态失效，请重新登录');
      setTimeout(function () { location.reload(); }, 1500);
    });
    NET.on('kicked', function (m) {
      toast(m && m.reason === 'banned' ? '这个账号已被封禁' : '你被管理员请下线了');
      setTimeout(function () { location.reload(); }, 2000);
    });
    /* 管理员后台的实时操作 */
    NET.on('wallet', function (w) {
      if (window.SHOP) SHOP.applyRemote(w);
    });
    NET.on('cmd', function (cmd) { applyAdminCmd(cmd); });
    NET.on('ann', function (a) { announce(a.text); });
    NET.on('tick', function (m) {
      if (m.online && m.online !== App.onlineShown) {
        App.onlineShown = m.online;
        updateHUD();
      }
    });

    updateHUD();
    if (ok) {
      setTimeout(function () {
        toast(API.mode === 'server'
          ? '你已进入广场 · 账号已存进服务器'
          : '欢迎，' + acc.name + ' · 账号已存在这台设备上');
      }, 1200);
    }
  }

  function ensureRemote(m) {
    let r = App.remotes.get(m.id);
    if (!r) {
      r = new A.Actor({ id: m.id, name: m.name || '访客', look: m.look, kind: 'remote' });
      r.resize(App.L);
      r.x = m.x != null ? m.x : App.L.W * 0.5;
      r.y = m.y != null ? m.y : App.L.groundY - r.h;
      r.lastSeen = Date.now();
      App.remotes.set(m.id, r);
      updateHUD();
    }
    return r;
  }

  /* ---------------- HUD ---------------- */
  function updateHUD() {
    if (!App.me) return;
    const all = [App.me].concat(Array.from(App.remotes.values()));
    const chip = $('#onlineChip');
    if (chip) {
      if (API.mode === 'server') {
        chip.className = 'chip';
        chip.textContent = '联机 ' + all.length + ' 人';
        chip.title = '所有人都在同一个广场，别的设备登录也看得见你';
      } else {
        chip.className = 'chip chip-local';
        chip.textContent = '单机 · ' + all.length + ' 人';
        chip.title = '没有后端：只有这台电脑上的标签页能互相看见。点一下看怎么改成联机';
      }
    }
    if (all.length === 1) {
      $('#peopleList').innerHTML = '<span class="person empty">' +
        (API.mode === 'server' ? '广场上还没别人' : '这台设备上还没别人') + '</span>';
      return;
    }
    $('#peopleList').innerHTML = all.slice(0, 10).map(function (a) {
      const c = AV.OUTFITS[AV.norm(a.look).outfit];
      return '<span class="person' + (a.isLocal ? ' me' : '') + '"><i style="background:' + c + '"></i>' + esc(a.name) + '</span>';
    }).join('');
  }

  /* ---------------- 交互事件 ---------------- */
  function onBlockHit(actor, p) {
    const now = performance.now();
    if (now - blockCool < 900) return;
    blockCool = now;
    SC.burst(p.x + p.w / 2, p.y - 4, 18);
    if (actor.isLocal) {
      const lines = ['叮！获得一枚好运', '今天运气 +1', '啪，彩带出来了', '这里藏着个小惊喜', '弹出的都是祝福'];
      actor.say(lines[Math.floor(Math.random() * lines.length)], 4);
    }
  }

  function onBounce(actor) {
    SC.burst(actor.cx, actor.y + actor.h, 8);
  }

  /* ---------------- 圣诞老人：每日金币 ---------------- */
  function tryClaim() {
    if (!App.me || !window.NPC || !NPC.santa) return;
    if (!NPC.near(App.me)) {
      toast('先跳到最上面的云台上，圣诞老人站在那儿');
      return;
    }
    if (!window.SHOP) return;
    const r = SHOP.claim();
    if (r.ok) {
      SC.burst(NPC.cx(), NPC.santa.y + NPC.santa.h * 0.4, 26);
      toast('🪙 +' + r.got + ' 金币，去商城看看有什么新衣服');
      santaSayText = '圣诞快乐！明天再来～';
      santaSayT = 4;
    } else {
      toast(r.msg);
      santaSayText = '今天已经给过你啦';
      santaSayT = 3;
    }
  }

  function sendChat(text) {
    text = (text || '').trim();
    if (!text || !App.me) return;
    App.me.say(text, 6);
    NET.sendChat(text);
    const inp = $('#chatInput');
    if (inp) { inp.value = ''; inp.blur(); }
  }

  /* ---------------- 后台指令 / 公告 ---------------- */
  let announceTimer = null;
  function announce(text) {
    const el = $('#annBar');
    if (!el) { toast('📢 ' + text); return; }
    el.textContent = '📢 ' + text;
    el.classList.add('show');
    clearTimeout(announceTimer);
    announceTimer = setTimeout(function () { el.classList.remove('show'); }, 12000);
  }

  function applyAdminCmd(cmd) {
    if (!cmd || !cmd.type) return;
    if (cmd.type === 'warp') {
      if (!App.me || !App.L) return;
      let x = Number(cmd.x);
      let y = Number(cmd.y);
      if (cmd.dx != null || cmd.dy != null) {
        x = App.me.x + (Number(cmd.dx) || 0);
        y = App.me.y + (Number(cmd.dy) || 0);
      }
      x = Math.max(0, Math.min(App.L.W - App.me.w, x));
      y = Math.max(-600, Math.min(App.L.groundY, y));
      App.me.x = x;
      App.me.y = y;
      App.me.vx = 0;
      App.me.vy = 0;
      App.me.onGround = false;
      NET.sendState(App.me.x, App.me.y, 0, App.me.facing, false);
      SC.burst(App.me.cx, App.me.y + App.me.h * 0.5, 14);
      toast('你被传送到了新位置');
      return;
    }
    if (cmd.type === 'say') {
      if (App.me) App.me.say(String(cmd.text || ''), 8);
      return;
    }
    if (cmd.type === 'look' && cmd.look) {
      const look = AV.norm(cmd.look);
      if (App.me) App.me.look = look;
      saveLookToAccount(look);
      toast('管理员给你换了造型');
    }
  }

  /* ---------------- 输入 ---------------- */
  function bindInput() {
    document.addEventListener('keydown', function (e) {
      if (isTyping()) return;
      if (window.MINE && MINE.isOpen()) return;
      const k = e.key.toLowerCase();
      if (k === 'a' || k === 'arrowleft') { keys.left = true; e.preventDefault(); }
      else if (k === 'd' || k === 'arrowright') { keys.right = true; e.preventDefault(); }
      else if (k === ' ' || k === 'spacebar' || k === 'w' || k === 'arrowup') {
        e.preventDefault();
        if (!e.repeat) jumpQueued = true;
      }
      else if (k === 'e') {
        e.preventDefault();
        if (!e.repeat) tryClaim();
      }
    });
    document.addEventListener('keyup', function (e) {
      const k = e.key.toLowerCase();
      if (k === 'a' || k === 'arrowleft') keys.left = false;
      if (k === 'd' || k === 'arrowright') keys.right = false;
    });
    window.addEventListener('blur', function () { keys.left = keys.right = false; });

    const pad = $('#pad');
    pad.querySelectorAll('button').forEach(function (btn) {
      const k = btn.dataset.k;
      const down = function (ev) {
        ev.preventDefault();
        if (k === 'jump') jumpQueued = true;
        else keys[k] = true;
      };
      const up = function () {
        if (k !== 'jump') keys[k] = false;
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
    });
  }

  /* ---------------- 主循环 ---------------- */
  function update(dt) {
    const ctl = {
      left: keys.left, right: keys.right, jumpPressed: jumpQueued,
      onBlock: onBlockHit, onBounce: onBounce
    };
    jumpQueued = false;

    if (App.me) App.me.step(dt, App.L, ctl);

    App.remotes.forEach(function (r) { r.smooth(dt); });
    if (santaSayT > 0) santaSayT -= dt;

    SC.updateParticles(App.L, App.pal, dt);

    /* 位置广播 */
    netAcc += dt;
    if (App.me && netAcc > 0.09) {
      netAcc = 0;
      NET.sendState(App.me.x, App.me.y, App.me.vx, App.me.facing, App.me.onGround);
    }

    /* 远程超时清理 */
    hudAcc += dt;
    if (hudAcc > 1) {
      hudAcc = 0;
      const now = Date.now();
      let removed = false;
      App.remotes.forEach(function (r, id) {
        if (now - (r.lastSeen || 0) > 12000) { App.remotes.delete(id); removed = true; }
      });
      if (removed) updateHUD();
    }
  }

  function render(ts) {
    const t = ts / 1000;
    SC.draw(App.ctx, App.L, App.pal, t, App.lastDt);

    /* 云台上的圣诞老人：先画他，小人落在他前面时压住他一点也不奇怪 */
    if (window.NPC && NPC.santa) {
      let hint = '';
      if (santaSayT > 0) {
        hint = santaSayText;
      } else if (App.me && NPC.near(App.me)) {
        const narrow = (window.innerWidth || 900) < 720;
        hint = (window.SHOP && !SHOP.canClaimToday())
          ? '今天领过啦'
          : (narrow ? '点我领金币' : '按 E 领金币');
      }
      NPC.draw(App.ctx, t, {
        hint: hint,
        canClaim: window.SHOP ? SHOP.canClaimToday() : false
      });
    }

    const list = [];
    if (App.me) list.push(App.me);
    App.remotes.forEach(function (r) { list.push(r); });
    list.sort(function (a, b) { return (a.y + a.h) - (b.y + b.h); });
    for (let i = 0; i < list.length; i++) list[i].draw(App.ctx, App.L);

    SC.drawFX(App.ctx, App.L, App.pal, t);
  }

  let lastTs = 0;
  function frame(ts) {
    if (!lastTs) lastTs = ts;
    let dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0) dt = 0;
    App.lastDt = dt;
    App.t += dt;

    if (App.running && App.L) update(dt);
    if (App.L && App.pal) render(ts);

    requestAnimationFrame(frame);
  }

  /* ---------------- 启动流程 ---------------- */
  function boot() {
    App.canvas = document.getElementById('stage');
    App.ctx = App.canvas.getContext('2d');

    setSeason(SC.monthSeason(), 'auto');
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () { setTimeout(resize, 220); });

    bindInput();
    requestAnimationFrame(frame);

    /* 快捷语 */
    $('#quickChat').innerHTML = QUICK.map(function (q) {
      return '<button data-q="' + q + '">' + q + '</button>';
    }).join('');
    $('#quickChat').addEventListener('click', function (e) {
      const b = e.target.closest('button');
      if (b) sendChat(b.dataset.q);
    });

    /* 季节切换 */
    $('#seasonChip').addEventListener('click', cycleSeason);

    /* 聊天 */
    $('#chatForm').addEventListener('submit', function (e) {
      e.preventDefault();
      sendChat($('#chatInput').value);
    });

    /* 改形象 */
    $('#editLookBtn').addEventListener('click', function () {
      if (!App.me) return;
      openEditor(App.me.look, function (look) {
        toast('新造型已生效');
      });
    });

    /* 商城 */
    const shopBtn = $('#shopBtn');
    if (shopBtn) {
      shopBtn.addEventListener('click', function () {
        if (!window.SHOP) return;
        SHOP.open();
      });
    }
    const shopClose = $('#shopClose');
    if (shopClose) {
      shopClose.addEventListener('click', function () {
        if (window.SHOP) SHOP.close();
      });
    }
    if (window.SHOP) SHOP.bindButtons();

    /* 团队闯关：雷区小队 */
    const raidBtn = $('#raidBtn');
    if (raidBtn) {
      raidBtn.addEventListener('click', function () {
        if (!App.me) return;
        if (!window.MINE) return toast('闯关还在加载，稍等一下');
        const tst = $('#toast');
        if (tst) { tst.classList.remove('show'); tst.textContent = ''; }
        MINE.open();
      });
    }

    /* 直接点圣诞老人也能领 */
    App.canvas.addEventListener('pointerdown', function (e) {
      if (!window.NPC || !NPC.santa) return;
      const r = App.canvas.getBoundingClientRect();
      if (NPC.hitTest(e.clientX - r.left, e.clientY - r.top)) tryClaim();
    });

    /* 在线人数 / 模式：单机时点一下给出联机办法 */
    const onlineChip = $('#onlineChip');
    if (onlineChip) {
      onlineChip.addEventListener('click', function () {
        if (API.mode === 'server') return toast('所有人都在同一个广场里');
        toast('现在没有后端，只有这台电脑能看见你。起 server/index.js 或部署到云主机后，别人才看得见你');
      });
    }

    /* 退出 */
    const logout = $('#logoutBtn');
    if (logout) {
      logout.addEventListener('click', function () {
        try { API.clearToken(); } catch (e) {}
        NET.stop();
        location.reload();
      });
    }

    /* 自动季节 */
    setInterval(function () {
      if (App.seasonMode !== 'auto') return;
      const s = SC.monthSeason();
      if (s !== App.season) { setSeason(s, 'auto'); toast('季节变了：' + SC.PALETTES[s].name); }
    }, 30000);

    /* 登录表单：先尝试登录，没这个账号就直接注册（同样落库） */
    $('#loginForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const name = ($('#nickInput').value || '').trim();
      const pass = $('#passInput').value || '';
      if (!name) return toast('先给自己起个名字吧');
      if (name.length > 10) return toast('名字有点长，10 个字以内');
      if (pass.length < PASS_MIN) return toast('密码至少 ' + PASS_MIN + ' 位');

      const btn = $('#enterBtn');
      btn.disabled = true;

      /* 先确认这个账号该存在哪：服务器数据库，还是这台设备上 */
      await API.ready();

      try {
        const res = await API.login(name, pass);
        API.setToken(res.token);
        btn.disabled = false;
        enter({ id: res.user.id, name: res.user.name, look: res.user.look, wallet: res.user.wallet });
        return;
      } catch (err) {
        if (err.code !== 'no_user') {
          btn.disabled = false;
          if (err.code === 'bad_pass') return toast('密码不对哦，再想想');
          if (err.code === 'banned') return toast('这个账号被封禁了，找管理员问问');
          if (err.code === 'offline') return toast('连不上服务器，稍后再试');
          return toast('登录失败，稍后再试');
        }
      }

      /* 没有这个账号 -> 注册 */
      const look = AV.randomLook();
      let res;
      try {
        res = await API.register(name, pass, look);
      } catch (err) {
        btn.disabled = false;
        if (err.code === 'name_taken') return toast('这个名字已经有人用了');
        if (err.code === 'bad_pass') return toast('密码至少 ' + PASS_MIN + ' 位');
        if (err.code === 'quota') return toast('浏览器存储满了，清一点空间再试');
        if (err.code === 'offline') return toast('连不上服务器，稍后再试');
        return toast('注册失败，稍后再试');
      }

      API.setToken(res.token);
      btn.disabled = false;
      toast('账号已创建，先捏个小人');
      openEditor(res.user.look || look, function (look2) {
        API.saveLook(look2).catch(function () {});
        enter({ id: res.user.id, name: res.user.name, look: look2, wallet: res.user.wallet });
      });
    });

    /* 编辑保存 */
    $('#randomLook').addEventListener('click', function () {
      editLook = AV.randomLook();
      markOptions();
      toast('随机造型已生成');
    });
    $('#saveLook').addEventListener('click', function () {
      const look = AV.norm(editLook);
      saveLookToAccount(look);
      if (App.me) {
        App.me.look = look;
        NET.sendLook(look);
      }
      $('#editor').classList.add('hidden');
      const cb = editCb;
      editCb = null;
      if (cb) cb(look);
    });

    /* 换个账号 */
    $('#switchAccount').addEventListener('click', function () {
      API.clearToken();
      $('#passInput').value = '';
      $('#passInput').focus();
      toast('已切换账号');
    });

    /* 会话恢复：上次登录过的直接回广场；没会话就把昵称填好，输密码就行 */
    (async function () {
      await API.ready();
      if (API.remoteDown) {
        setTimeout(function () {
          toast('连不上配置的后端 ' + API.base + '，已退回本机模式');
        }, 800);
      }
      const ses = $('#switchAccount');
      if (API.hasToken()) {
        try {
          const d = await API.me();
          if (!d || !d.user) throw new Error('no_user');
          $('#nickInput').value = d.user.name;
          enter({ id: d.user.id, name: d.user.name, look: d.user.look, wallet: d.user.wallet });
          setTimeout(function () { toast('欢迎回来，' + d.user.name); }, 600);
          return;
        } catch (e) {
          API.clearToken();
        }
      }
      const ln = API.lastName();
      /* 登录卡上说清楚账号在哪、别人能不能看见你 */
      if ($('#loginHint')) {
        $('#loginHint').textContent = API.mode === 'server'
          ? '账号存在服务器：换台电脑登录同一个昵称，也能和你在同一个广场里。'
          : '本机模式：账号和形象都存在这台设备，只有这台电脑上的标签页能互相看见。';
      }
      if (ln) {
        $('#nickInput').value = ln;
        $('#loginHint').textContent = '上次是「' + ln + '」，输入密码继续。' +
          (API.mode === 'server' ? '' : '（本机模式：别人在另一台电脑上看不见你）');
        if (ses) ses.hidden = false;
      } else if (ses) {
        ses.hidden = true;
      }
    })();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.App = App;
})();
