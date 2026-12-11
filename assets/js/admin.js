/* =========================================================
   admin.js —— 6767 管理后台
   · 服务器模式：真正管人（加币、发物品、改密码、封禁、踢下线、传送、广播）
   · 本机模式（GitHub Pages 纯静态）：只能管这台浏览器里的账号
   ========================================================= */
(function () {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const AV = window.AV;
  const SHOP = window.SHOP;

  const S = {
    mode: 'unknown',
    users: [],
    live: [],
    current: null,          /* 抽屉里正在看的用户 */
    pick: new Set(),        /* 待发放的物品 key */
    cat: 'hair',
    q: '',
    tickCount: 0,
    polling: null,
    busy: false
  };

  /* ---------------- 小工具 ---------------- */
  let toastTimer = null;
  function toast(msg) {
    const el = $('#atoast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function ago(ts) {
    if (!ts) return '—';
    const d = Date.now() - Number(ts);
    if (d < 60000) return '刚刚';
    if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
    if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
    return Math.floor(d / 86400000) + ' 天前';
  }

  function hhmm(ts) {
    const d = new Date(Number(ts) || Date.now());
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function drawFace(cv, look, big) {
    const ctx = cv.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = big ? 54 : 40, h = big ? 66 : 50;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    cv.style.width = w + 'px';
    cv.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    AV.draw(ctx, {
      x: 0, y: 2, w: w, h: h - 2, look: AV.norm(look),
      facing: 1, onGround: true, vx: 0, vy: 0, walk: 0, blink: 0
    });
  }

  function errText(e) {
    const c = e && e.code;
    if (c === 'no_admin') return '管理登录已过期，请重新登录';
    if (c === 'offline') return '连不上服务器';
    if (c === 'no_server') return '本机模式下不能用这个功能';
    if (c === 'bad_pass') return '密码至少 4 位';
    if (c === 'banned') return '账号已被封禁';
    return (e && e.message) || '操作失败';
  }

  /* ---------------- 模式 ---------------- */
  function setMode(mode) {
    S.mode = mode;
    const chip = $('#modeChip');
    const text = $('#modeText');
    const hint = $('#gateHint');
    const fine = $('#gateFine');

    if (mode === 'server') {
      chip.className = 'chip ok';
      chip.textContent = '服务器模式';
      text.textContent = '连着后端数据库，可以对全服玩家实时操作';
      hint.textContent = '输入 ADMIN_KEY（启动服务端时设的环境变量，默认 6767admin）';
      fine.textContent = '服务端命令：ADMIN_KEY=你的密钥 PORT=8080 node server/index.js';
    } else {
      chip.className = 'chip warn';
      chip.textContent = '本机模式';
      text.textContent = '纯静态托管，只能管这台浏览器上的账号';
      hint.textContent = '输入本机管理密钥（默认 6767）';
      fine.textContent = '本机模式管不到别人的设备，跨设备实时操控需要启动 server/index.js';
    }
  }

  /* ---------------- 登录 ---------------- */
  async function tryResume() {
    if (!API.admin.hasToken()) return false;
    try {
      await API.admin.overview();
      return true;
    } catch (e) {
      API.admin.clear();
      return false;
    }
  }

  async function doLogin() {
    const key = $('#keyInput').value.trim();
    if (!key) return toast('先填密钥');
    const btn = $('#keyBtn');
    btn.disabled = true;
    try {
      const r = await API.admin.login(key);
      if (r && r.storage) {
        /* 服务器可能和页面探测结果不同，以后端为准 */
        setMode(r.storage === 'local' ? 'local' : 'server');
      }
      unlock();
      toast('欢迎，' + ((r && r.label) || '管理员'));
    } catch (e) {
      toast(errText(e));
    } finally {
      btn.disabled = false;
    }
  }

  function unlock() {
    $('#gate').classList.add('hidden');
    $('#panel').classList.remove('hidden');
    $('#adminOut').classList.remove('hidden');
    if (S.mode === 'local') {
      const note = $('#localNote');
      note.classList.remove('hidden');
      note.innerHTML = '你现在是<strong>本机模式</strong>：账号存在这台设备的浏览器里，' +
        '所以只能管理这台设备上的账号，别的玩家设备上看不到。<br>' +
        '想要真正实时管全服，请在有 Node 的机器上跑 <code>ADMIN_KEY=你的密钥 node server/index.js</code>，' +
        '然后访问 <code>http://localhost:8080/admin.html</code>。本机管理密钥存放在 ' +
        '<code>localStorage["sq6767.adminKey"]</code>。';
    }
    refreshAll();
    if (!S.polling) {
      S.polling = setInterval(() => {
        if (document.hidden) return;
        S.tickCount++;
        poll();
      }, 1800);
    }
  }

  function lock() {
    if (S.polling) { clearInterval(S.polling); S.polling = null; }
    API.admin.clear();
    $('#panel').classList.add('hidden');
    $('#gate').classList.remove('hidden');
    $('#adminOut').classList.add('hidden');
    closeDrawer();
  }

  /* ---------------- 数据 ---------------- */
  async function refreshAll() {
    await Promise.all([loadOverview(), loadUsers(), loadLive(), loadLogs()]);
  }

  async function loadOverview() {
    let o;
    try { o = await API.admin.overview(); }
    catch (e) { if (e.code === 'no_admin') lock(); return; }
    const stats = [
      { k: '用户总数', v: o.users, cls: '' },
      { k: '在线', v: o.online, cls: 'green' },
      { k: '今日新增', v: o.todayNew, cls: 'blue' },
      { k: '金币总量', v: o.coins, cls: 'amber' },
      { k: '已购物品', v: o.ownedCount, cls: 'pink' },
      { k: '封禁中', v: o.banned, cls: '' }
    ];
    $('#stats').innerHTML = stats.map(function (s) {
      return '<div class="stat ' + s.cls + '"><b>' + s.v + '</b><span>' + s.k + '</span></div>';
    }).join('');
  }

  async function loadUsers() {
    let r;
    try { r = await API.admin.users(S.q); }
    catch (e) { if (e.code === 'no_admin') lock(); return; }
    S.users = (r && r.users) || [];
    renderUsers();
  }

  async function loadLive() {
    if (S.mode !== 'server') {
      $('#liveMeta').textContent = '本机模式看不到别的设备';
      renderLive([]);
      return;
    }
    let r;
    try { r = await API.admin.live(); }
    catch (e) { return; }
    S.live = (r && r.players) || [];
    $('#liveMeta').textContent = S.live.length + ' 人在线 · ' + hhmm(r.now);
    renderLive(S.live);
  }

  async function loadLogs() {
    let r;
    try { r = await API.admin.logs(40); } catch (e) { return; }
    const logs = (r && r.logs) || [];
    $('#logList').innerHTML = logs.length
      ? logs.map(function (l) {
        return '<div class="log-row"><span class="t">' + hhmm(l.ts) + '</span>' +
          '<span class="a">' + esc(l.action) + '</span>' +
          '<span class="d">' + esc(l.target || '') + (l.detail ? ' · ' + esc(l.detail) : '') + '</span></div>';
      }).join('')
      : '<div class="fine">还没有操作记录</div>';
  }

  function poll() {
    loadLive();
    if (S.tickCount % 2 === 0) loadOverview();
    if (S.tickCount % 3 === 0) { loadUsers(); loadLogs(); }
  }

  /* ---------------- 渲染：用户表 ---------------- */
  function renderUsers() {
    const rows = $('#userRows');
    if (!S.users.length) {
      rows.innerHTML = '<tr><td colspan="6" class="muted" style="padding:22px;text-align:center">没有匹配的账号</td></tr>';
      return;
    }
    rows.innerHTML = S.users.map(function (u) {
      const st = u.banned
        ? '<span class="pill-tag banned">封禁</span>'
        : (u.online ? '<span class="pill-tag on">在线</span>' : '<span class="pill-tag off">离线</span>');
      return '<tr data-id="' + esc(u.id) + '">' +
        '<td class="name">' + esc(u.name) + (u.note ? ' <span class="muted">（' + esc(u.note) + '）</span>' : '') + '</td>' +
        '<td>🪙 ' + u.coins + '</td>' +
        '<td class="muted">' + (u.owned ? u.owned.length : 0) + '</td>' +
        '<td>' + st + '</td>' +
        '<td class="muted">' + ago(u.seen) + '</td>' +
        '<td><button class="btn small ghost" data-act="open" data-id="' + esc(u.id) + '">管理</button></td>' +
        '</tr>';
    }).join('');
  }

  /* ---------------- 渲染：在线实时 ---------------- */
  function renderLive(players) {
    const box = $('#liveList');
    if (!players.length) {
      box.innerHTML = '<div class="live-empty">现在没有人在广场上</div>';
      return;
    }
    const keep = {};
    box.querySelectorAll('.psn').forEach(function (n) { keep[n.dataset.id] = n; });
    box.innerHTML = players.map(function (p) {
      return '<div class="psn" data-id="' + esc(p.id) + '">' +
        '<div class="psn-top">' +
        '<canvas data-cv="' + esc(p.id) + '"></canvas>' +
        '<div><div class="nm">' + esc(p.name) + '</div>' +
        '<div class="meta">🪙 ' + p.coins + ' · x ' + (p.x == null ? '—' : p.x) + '</div></div>' +
        '</div>' +
        '<div class="acts">' +
        '<button data-act="warp-l" data-id="' + esc(p.id) + '">← 左移</button>' +
        '<button data-act="warp-r" data-id="' + esc(p.id) + '">右移 →</button>' +
        '<button data-act="say" data-id="' + esc(p.id) + '">喊话</button>' +
        '<button data-act="kick" data-id="' + esc(p.id) + '">踢</button>' +
        '</div></div>';
    }).join('');
    players.forEach(function (p) {
      const cv = box.querySelector('canvas[data-cv="' + p.id + '"]');
      if (cv) drawFace(cv, p.look, false);
    });
  }

  /* ---------------- 抽屉 ---------------- */
  function openDrawer(id) {
    const u = S.users.find(function (x) { return String(x.id) === String(id); });
    if (!u) return toast('找不到这个账号，刷新一下');
    S.current = u;
    S.pick.clear();
    S.cat = 'hair';
    $('#drawerName').textContent = u.name;
    $('#drawerMeta').textContent = 'ID ' + u.id + ' · 注册于 ' + ago(u.created) + ' · 最后在线 ' + ago(u.seen);
    drawFace($('#drawerCv'), u.look, true);
    renderDrawerBody();
    $('#mask').classList.remove('hidden');
    $('#drawer').classList.remove('hidden');
  }

  function closeDrawer() {
    $('#mask').classList.add('hidden');
    $('#drawer').classList.add('hidden');
    S.current = null;
  }

  function renderDrawerBody() {
    const u = S.current;
    if (!u) return;
    const cats = SHOP.GROUPS.map(function (g) {
      return '<button data-cat="' + g.k + '"' + (S.cat === g.k ? ' class="on"' : '') + '>' + g.label + '</button>';
    }).join('');
    const items = SHOP.itemsOf(S.cat).map(function (it) {
      const key = it.k + ':' + it.v;
      const owned = u.owned && u.owned.indexOf(key) !== -1;
      if (owned) return '';
      return '<button class="item' + (S.pick.has(key) ? ' on' : '') + '" data-item="' + key + '">' +
        esc(it.name) + '<span class="p">🪙 ' + it.price + '</span></button>';
    }).join('');

    $('#drawerBody').innerHTML =
      '<div class="sect">' +
      '<b>金币</b>' +
      '<div class="wallet-line">当前 <b>🪙 ' + u.coins + '</b>' + (u.banned ? ' · <span style="color:#b03a37">已封禁</span>' : '') + '</div>' +
      '<div class="row">' +
      '<input id="gCoin" type="number" placeholder="数量" min="1" />' +
      '<button class="btn small primary" data-act="coin-add">加</button>' +
      '<button class="btn small ghost" data-act="coin-sub">扣</button>' +
      '<button class="btn small ghost" data-act="coin-100">+100</button>' +
      '<button class="btn small ghost" data-act="coin-500">+500</button>' +
      '</div></div>' +

      '<div class="sect">' +
      '<b>发物品<span class="fine"> · 已选 ' + S.pick.size + '</span></b>' +
      '<div class="cat-tabs">' + cats + '</div>' +
      '<div class="item-grid">' + (items || '<div class="fine">这一类他全都有了</div>') + '</div>' +
      '<div class="row" style="margin-top:10px">' +
      '<button class="btn small primary" data-act="give">发放选中</button>' +
      '<button class="btn small ghost" data-act="give-all">全品类随机送 3 件</button>' +
      '</div></div>' +

      '<div class="sect">' +
      '<b>实时操作</b>' +
      '<div class="row">' +
      '<button class="btn small ghost" data-act="warp-l">← 左移</button>' +
      '<button class="btn small ghost" data-act="warp-r">右移 →</button>' +
      '<button class="btn small ghost" data-act="warp-up">送上去 ↑</button>' +
      '<button class="btn small ghost" data-act="say">头顶喊话</button>' +
      '<button class="btn small ghost" data-act="relook">随机换装</button>' +
      '</div><p class="fine">传送和喊话要等他在线，下一次心跳就会生效。</p></div>' +

      '<div class="sect">' +
      '<b>账号</b>' +
      '<div class="row">' +
      '<input id="newPass" type="text" placeholder="新密码（≥4 位）" />' +
      '<button class="btn small ghost" data-act="setpass">重置密码</button>' +
      '</div>' +
      '<div class="row" style="margin-top:8px">' +
      '<button class="btn small ' + (u.banned ? 'primary' : 'danger') + '" data-act="ban">' + (u.banned ? '解除封禁' : '封禁账号') + '</button>' +
      '<button class="btn small ghost" data-act="kick">踢下线</button>' +
      '<button class="btn small danger" data-act="del">删除账号</button>' +
      '</div>' +
      '<div class="row" style="margin-top:8px">' +
      '<input id="noteInput" type="text" placeholder="备注（只有你能看到）" value="' + esc(u.note || '') + '" style="width:100%;flex:1" />' +
      '<button class="btn small ghost" data-act="note">保存</button>' +
      '</div></div>';
  }

  async function afterChange(id) {
    await Promise.all([loadUsers(), loadOverview(), loadLive()]);
    if (S.current && String(S.current.id) === String(id)) {
      const u = S.users.find(function (x) { return String(x.id) === String(id); });
      if (u) S.current = u;
      drawFace($('#drawerCv'), S.current.look, true);
      renderDrawerBody();
    }
  }

  /* ---------------- 动作 ---------------- */
  async function act(name, id, el) {
    if (S.busy) return;
    const u = S.current;
    const targetId = id || (u && u.id);
    if (!targetId) return;

    const run = async function (fn, okMsg) {
      S.busy = true;
      try {
        await fn();
        if (okMsg) toast(okMsg);
        await afterChange(targetId);
      } catch (e) {
        toast(errText(e));
        if (e && e.code === 'no_admin') lock();
      } finally {
        S.busy = false;
      }
    };

    if (name === 'open') return openDrawer(id);

    if (name === 'coin-add' || name === 'coin-sub' || name === 'coin-100' || name === 'coin-500') {
      let n = 0;
      if (name === 'coin-100') n = 100;
      else if (name === 'coin-500') n = 500;
      else {
        n = Math.abs(parseInt(($('#gCoin') || {}).value, 10) || 0);
        if (!n) return toast('先填个数量');
        if (name === 'coin-sub') n = -n;
      }
      return run(function () { return API.admin.grant(targetId, n, []); }, (n > 0 ? '+' : '') + n + ' 金币');
    }

    if (name === 'give') {
      if (!S.pick.size) return toast('先选几件物品');
      const list = Array.from(S.pick);
      return run(function () { return API.admin.grant(targetId, 0, list); }, '发放了 ' + list.length + ' 件物品');
    }

    if (name === 'give-all') {
      const pool = SHOP.items.filter(function (it) {
        return !u || !u.owned || u.owned.indexOf(it.k + ':' + it.v) === -1;
      });
      if (!pool.length) return toast('商城里的东西他已经全有了');
      const list = [];
      for (let i = 0; i < 3 && pool.length; i++) {
        const idx = Math.floor(Math.random() * pool.length);
        list.push(pool[idx].k + ':' + pool[idx].v);
        pool.splice(idx, 1);
      }
      return run(function () { return API.admin.grant(targetId, 0, list); }, '随手送了 ' + list.length + ' 件');
    }

    if (name === 'warp-l' || name === 'warp-r' || name === 'warp-up') {
      const dx = name === 'warp-l' ? -180 : (name === 'warp-r' ? 180 : 0);
      const dy = name === 'warp-up' ? -160 : 0;
      return run(function () { return API.admin.cmd(targetId, 'warp', { dx: dx, dy: dy }); }, '已发出传送指令');
    }

    if (name === 'say') {
      const text = window.prompt('在他头顶说一句（最多 40 字）', '管理员找你有点事');
      if (!text) return;
      return run(function () { return API.admin.cmd(targetId, 'say', { text: text.slice(0, 40) }); }, '已喊话');
    }

    if (name === 'relook') {
      const look = AV.randomLook();
      return run(function () { return API.admin.look(targetId, look); }, '给他换了个造型');
    }

    if (name === 'setpass') {
      const pass = ($('#newPass') || {}).value || '';
      if (pass.length < 4) return toast('新密码至少 4 位');
      return run(function () { return API.admin.setpass(targetId, pass); }, '密码已重置，旧登录已失效');
    }

    if (name === 'ban') {
      const banned = !(u && u.banned);
      if (banned && !window.confirm('封禁「' + (u ? u.name : targetId) + '」？他会被立刻踢下线，且无法再登录。')) return;
      return run(function () { return API.admin.ban(targetId, banned); }, banned ? '已封禁' : '已解除封禁');
    }

    if (name === 'kick') {
      return run(function () { return API.admin.kick(targetId); }, '已踢下线');
    }

    if (name === 'del') {
      if (!window.confirm('删除「' + (u ? u.name : targetId) + '」的账号？形象、金币、购买记录都会没，且不能恢复。')) return;
      return run(async function () {
        await API.admin.del(targetId);
        closeDrawer();
      }, '账号已删除');
    }

    if (name === 'note') {
      const note = ($('#noteInput') || {}).value || '';
      return run(function () { return API.admin.note(targetId, note); }, '备注已保存');
    }
  }

  /* ---------------- 事件 ---------------- */
  function bind() {
    $('#keyBtn').addEventListener('click', doLogin);
    $('#keyInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });
    $('#adminOut').addEventListener('click', lock);

    $('#refreshBtn').addEventListener('click', function () {
      refreshAll();
      toast('已刷新');
    });

    $('#annBtn').addEventListener('click', async function () {
      const text = $('#annInput').value.trim();
      if (!text) return toast('先写点什么');
      try {
        await API.admin.broadcast(text);
        $('#annInput').value = '';
        toast('公告已发出');
        loadLogs();
      } catch (e) { toast(errText(e)); }
    });
    $('#annInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') $('#annBtn').click();
    });

    $('#searchBtn').addEventListener('click', function () {
      S.q = $('#searchInput').value.trim();
      loadUsers();
    });
    $('#searchInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') $('#searchBtn').click();
    });
    $('#clearSearch').addEventListener('click', function () {
      S.q = '';
      $('#searchInput').value = '';
      loadUsers();
    });

    $('#userRows').addEventListener('click', function (e) {
      const btn = e.target.closest('[data-act]');
      if (btn) return act(btn.dataset.act, btn.dataset.id);
      const tr = e.target.closest('tr[data-id]');
      if (tr) openDrawer(tr.dataset.id);
    });

    $('#liveList').addEventListener('click', function (e) {
      const btn = e.target.closest('[data-act]');
      if (btn) return act(btn.dataset.act, btn.dataset.id);
      const card = e.target.closest('.psn');
      if (card) openDrawer(card.dataset.id);
    });

    $('#drawerBody').addEventListener('click', function (e) {
      const catBtn = e.target.closest('[data-cat]');
      if (catBtn) {
        S.cat = catBtn.dataset.cat;
        renderDrawerBody();
        return;
      }
      const item = e.target.closest('[data-item]');
      if (item) {
        const key = item.dataset.item;
        if (S.pick.has(key)) S.pick.delete(key); else S.pick.add(key);
        renderDrawerBody();
        return;
      }
      const btn = e.target.closest('[data-act]');
      if (btn) act(btn.dataset.act, S.current && S.current.id);
    });

    $('#drawerClose').addEventListener('click', closeDrawer);
    $('#mask').addEventListener('click', closeDrawer);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && S.current) closeDrawer();
    });
  }

  /* ---------------- 启动 ---------------- */
  async function boot() {
    bind();
    await API.ready();
    setMode(API.mode);
    if (await tryResume()) {
      unlock();
    } else {
      $('#keyInput').focus();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
