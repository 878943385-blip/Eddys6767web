/* =========================================================
   api.js —— 真后端接口封装（账号、形象、同步、聊天）
   默认同源；如果页面放在别处（如 GitHub Pages），
   只要在 config.js 里把 PLAZA_API 指到后端地址即可。
   ========================================================= */
(function (global) {
  'use strict';

  const BASE = String(global.PLAZA_API || '').replace(/\/+$/, '');
  const KEY = 'sq6767.token';
  let token = '';

  try { token = localStorage.getItem(KEY) || ''; } catch (e) { token = ''; }

  function setToken(t) {
    token = t || '';
    try {
      if (token) localStorage.setItem(KEY, token);
      else localStorage.removeItem(KEY);
    } catch (e) { /* ignore */ }
  }

  async function post(path, body) {
    let res;
    try {
      res = await fetch(BASE + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
      });
    } catch (e) {
      const err = new Error('offline');
      err.code = 'offline';
      throw err;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      const err = new Error((data && data.error) || ('http_' + res.status));
      err.code = (data && data.error) || 'http_' + res.status;
      err.status = res.status;
      throw err;
    }
    return data || {};
  }

  const API = {
    base: BASE,
    token() { return token; },
    hasToken() { return !!token; },
    setToken: setToken,
    clearToken() { setToken(''); },

    register(name, pass, look) { return post('/api/register', { name: name, pass: pass, look: look }); },
    login(name, pass) { return post('/api/login', { name: name, pass: pass }); },
    me() { return post('/api/me', { token: token }); },
    saveLook(look) { return post('/api/look', { token: token, look: look }); },
    chat(text) { return post('/api/chat', { token: token, text: text }); },
    sync(payload) { return post('/api/sync', Object.assign({ token: token }, payload)); },
    health() { return post('/api/health', {}); }
  };

  global.API = API;
})(window);
