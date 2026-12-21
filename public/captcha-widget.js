/*!
 * 验证码组件（零依赖）：一个 script 标签引入，一个 div 挂载，出题/校验/取 token 全自动。
 * 用法见 /docs.html。
 */
(function (global) {
  'use strict';

  var scriptSrc = (document.currentScript && document.currentScript.src) || '';
  var DEFAULT_BASE = scriptSrc ? new URL(scriptSrc).origin : location.origin;
  var CSS_ID = 'cw-style';

  var CSS = [
    '.cw-box{display:inline-block;font:13px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#e8ecf4}',
    '.cw-stage{position:relative;background:#101724;border:1px solid rgba(255,255,255,.1);border-radius:10px;overflow:hidden;user-select:none;-webkit-user-select:none}',
    '.cw-stage img.bg{display:block;width:100%;height:100%}',
    '.cw-piece{position:absolute;pointer-events:none}',
    '.cw-track{position:relative;margin-top:10px;height:40px;border-radius:20px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);cursor:grab;touch-action:none}',
    '.cw-track.dragging{cursor:grabbing}',
    '.cw-thumb{position:absolute;top:-1px;left:0;width:42px;height:40px;border-radius:20px;background:linear-gradient(135deg,#6ee7b7,#4cc9a0);display:flex;align-items:center;justify-content:center;color:#06231a;font-weight:700;font-size:14px;pointer-events:none}',
    '.cw-track.done .cw-thumb{background:linear-gradient(135deg,#8ff0c8,#5fd7ae)}',
    '.cw-ch{position:absolute;transform:translate(-50%,-50%);cursor:pointer;font-family:"Songti SC","PingFang SC",serif;font-weight:700;color:#e8ecf4;text-shadow:0 2px 6px rgba(0,0,0,.6);transition:color .15s,text-shadow .15s}',
    '.cw-ch.sel{color:#6ee7b7;text-shadow:0 0 14px rgba(110,231,183,.85)}',
    '.cw-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px}',
    '.cw-in{flex:1;min-width:120px;background:rgba(0,0,0,.3);border:1px solid rgba(255,255,255,.12);color:#e8ecf4;padding:8px 12px;border-radius:8px;font-size:14px;letter-spacing:3px;outline:none;font-family:inherit}',
    '.cw-in:focus{border-color:rgba(110,231,183,.6)}',
    '.cw-btn{border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.07);color:#e8ecf4;padding:8px 14px;border-radius:8px;font-size:13px;cursor:pointer;font-family:inherit;transition:.18s}',
    '.cw-btn:hover{background:rgba(255,255,255,.13)}',
    '.cw-btn.pri{background:linear-gradient(135deg,#6ee7b7,#4cc9a0);border-color:transparent;color:#06231a;font-weight:600}',
    '.cw-btn:disabled{opacity:.45;cursor:not-allowed}',
    '.cw-tip{color:#8b95a9;font-size:12px;margin:6px 0 0}',
    '.cw-msg{font-size:12px;margin-top:8px;min-height:18px;color:#8b95a9}',
    '.cw-msg.ok{color:#6ee7b7}',
    '.cw-msg.err{color:#fb7185}'
  ].join('');

  function injectCSS() {
    if (document.getElementById(CSS_ID)) return;
    var s = document.createElement('style');
    s.id = CSS_ID;
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function api(base, p, body, method) {
    return fetch(base + p, {
      method: method || (body ? 'POST' : 'GET'),
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().then(function (b) {
        if (!r.ok || b.ok === false) {
          var err = new Error(b.message || b.error || ('HTTP ' + r.status));
          err.code = b.error;
          err.status = r.status;
          err.body = b;
          throw err;
        }
        return b;
      });
    });
  }

  function Captcha(root, opts) {
    var o = opts || {};
    this.root = root;
    this.base = String(o.apiBase || DEFAULT_BASE).replace(/\/+$/, '');
    this.type = o.type || 'char';
    this.level = o.level || 'hard';
    this.onSuccess = o.onSuccess || function () {};
    this.onError = o.onError || function () {};
    this.challenge = null;
    this.selected = [];
    this.traj = [];
    this.token = null;
    this.busy = false;
    injectCSS();
    this.box = el('div', 'cw-box');
    root.appendChild(this.box);
    this.load();
  }

  Captcha.prototype.msg = function (text, type) {
    if (!this.msgEl) return;
    this.msgEl.textContent = text || '';
    this.msgEl.className = 'cw-msg' + (type ? ' ' + type : '');
  };

  Captcha.prototype.load = function () {
    var self = this;
    this.busy = true;
    this.token = null;
    this.box.innerHTML = '';
    this.msgEl = el('div', 'cw-msg', '题目加载中…');
    this.box.appendChild(this.msgEl);
    api(this.base, '/api/captcha/challenge', { type: this.type, level: this.level })
      .then(function (c) {
        self.challenge = c;
        self.box.innerHTML = '';
        self.msgEl = el('div', 'cw-msg');
        self.render(c);
        self.box.appendChild(self.msgEl);
        self.msg('');
      })
      .catch(function (e) {
        self.busy = false;
        self.box.innerHTML = '';
        self.msgEl = el('div', 'cw-msg', '题目加载失败：' + e.message);
        self.msgEl.className = 'cw-msg err';
        self.box.appendChild(self.msgEl);
        self.onError(e);
      });
  };

  Captcha.prototype.render = function (c) {
    var self = this;
    this.selected = [];
    this.traj = [];

    if (c.type === 'char') {
      var img = el('img', 'bg');
      img.src = c.image;
      img.alt = '验证码';
      img.style.borderRadius = '10px';
      var row = el('div', 'cw-row');
      var input = el('input', 'cw-in');
      input.type = 'text';
      input.maxLength = c.length;
      input.placeholder = '输入 ' + c.length + ' 位字符（不区分大小写）';
      input.autocomplete = 'off';
      this.input = input;
      var go = el('button', 'cw-btn pri', '确认');
      var re = el('button', 'cw-btn', '换一张');
      go.onclick = function () { self.submit(input.value); };
      re.onclick = function () { self.load(); };
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') self.submit(input.value); });
      row.appendChild(input); row.appendChild(go); row.appendChild(re);
      this.box.appendChild(img);
      this.box.appendChild(row);
      setTimeout(function () { input.focus(); }, 30);
      this.busy = false;
      return;
    }

    var stage = el('div', 'cw-stage');
    stage.style.width = c.width + 'px';
    stage.style.maxWidth = '100%';
    stage.style.height = c.height + 'px';

    if (c.type === 'slider') {
      var bg = el('img', 'bg');
      bg.src = c.image;
      bg.alt = '';
      var piece = el('img', 'cw-piece');
      piece.src = c.pieceImage;
      piece.alt = '';
      piece.style.left = '0px';
      piece.style.top = c.pieceY + 'px';
      stage.appendChild(bg); stage.appendChild(piece);
      this.box.appendChild(stage);

      var track = el('div', 'cw-track');
      track.style.width = c.width + 'px';
      track.style.maxWidth = '100%';
      var thumb = el('div', 'cw-thumb', '→');
      track.appendChild(thumb);
      this.box.appendChild(track);
      this.box.appendChild(el('p', 'cw-tip', '拖动滑块让拼图对齐缺口，轨迹会被服务端复核'));

      var maxX = c.maxX, cur = 0, startX = 0, startThumb = 0, dragging = false, t0 = 0;

      function paint() {
        thumb.style.left = cur + 'px';
        piece.style.left = cur + 'px';
      }
      function sample(e) {
        self.traj.push({ x: Math.round(cur), y: Math.round(e.clientY), t: Math.round(performance.now() - t0) });
      }
      track.addEventListener('pointerdown', function (e) {
        if (self.busy) return;
        dragging = true;
        t0 = performance.now();
        startX = e.clientX;
        startThumb = cur;
        self.traj = [];
        track.classList.add('dragging');
        track.setPointerCapture(e.pointerId);
        sample(e);
      });
      track.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        cur = Math.max(0, Math.min(maxX, startThumb + (e.clientX - startX)));
        paint();
        sample(e);
      });
      track.addEventListener('pointerup', function (e) {
        if (!dragging) return;
        dragging = false;
        track.classList.remove('dragging');
        sample(e);
      });
      this.paintSlider = paint;

      var row2 = el('div', 'cw-row');
      var go2 = el('button', 'cw-btn pri', '确认');
      var re2 = el('button', 'cw-btn', '换一张');
      go2.onclick = function () {
        self.submit({ x: Math.round(cur), trajectory: self.traj.slice() });
      };
      re2.onclick = function () { self.load(); };
      row2.appendChild(go2); row2.appendChild(re2);
      this.box.appendChild(row2);
      this.busy = false;
      return;
    }

    if (c.type === 'click') {
      var tip = el('p', 'cw-tip', '请点击所有「<b style="color:#6ee7b7">' + c.prompt.label + '</b>」，共 ' + c.prompt.count + ' 个');
      this.box.appendChild(tip);
      c.items.forEach(function (it) {
        var s = el('span', 'cw-ch', it.ch);
        s.style.left = it.x + 'px';
        s.style.top = it.y + 'px';
        s.style.fontSize = it.size + 'px';
        s.style.transform = 'translate(-50%,-50%) rotate(' + it.rot + 'deg)';
        s.onclick = function () {
          var i = self.selected.indexOf(it.ch);
          if (i >= 0) { self.selected.splice(i, 1); s.classList.remove('sel'); }
          else { self.selected.push(it.ch); s.classList.add('sel'); }
        };
        stage.appendChild(s);
      });
      this.box.appendChild(stage);

      var row3 = el('div', 'cw-row');
      var go3 = el('button', 'cw-btn pri', '确认');
      var re3 = el('button', 'cw-btn', '换一张');
      go3.onclick = function () { self.submit(self.selected.slice()); };
      re3.onclick = function () { self.load(); };
      row3.appendChild(go3); row3.appendChild(re3);
      this.box.appendChild(row3);
      this.busy = false;
    }
  };

  Captcha.prototype.submit = function (answer) {
    if (this.busy || !this.challenge) return;
    var self = this;
    this.busy = true;
    this.msg('校验中…');
    api(this.base, '/api/captcha/verify', { challengeId: this.challenge.challengeId, answer: answer })
      .then(function (r) {
        self.token = r.token;
        self.msg('校验通过，令牌 ' + r.expiresIn + ' 秒内有效', 'ok');
        self.busy = true;
        self.onSuccess(r.token, r);
      })
      .catch(function (e) {
        self.busy = false;
        var left = e.body && typeof e.body.remainingAttempts === 'number' ? '，还可错 ' + e.body.remainingAttempts + ' 次' : '';
        self.msg((e.body && e.body.message ? e.body.message : e.message) + left, 'err');
        // 挑战过期 / 错满次数 / 限流：直接换新题
        if (e.status === 410 || e.status === 429) setTimeout(function () { self.load(); }, 900);
        self.onError(e);
      });
  };

  Captcha.prototype.reset = function () { this.load(); };
  Captcha.prototype.getToken = function () { return this.token; };

  function mount(target, opts) {
    var node = typeof target === 'string' ? document.querySelector(target) : target;
    if (!node) throw new Error('CaptchaWidget.mount: 找不到挂载节点');
    var inst = new Captcha(node, opts);
    node.__captcha = inst;
    return inst;
  }

  // data-captcha 自动初始化：<div data-captcha data-type="slider" data-level="hard"></div>
  function autoInit() {
    var list = document.querySelectorAll('[data-captcha]');
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (n.__captcha) continue;
      mount(n, {
        type: n.getAttribute('data-type') || 'char',
        level: n.getAttribute('data-level') || 'hard',
        apiBase: n.getAttribute('data-api-base') || undefined
      });
    }
  }

  global.CaptchaWidget = { mount: mount, Captcha: Captcha };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoInit);
  else autoInit();
})(window);
