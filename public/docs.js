(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var state = { challenge: null, selected: [], token: null };

  $('baseUrl').textContent = location.origin;
  $('curlBase').textContent = location.origin;

  // 文档里的地址占位符统一填成当前站点
  ['wSrc', 'wSrc2', 'wBase', 'mBase'].forEach(function (id) {
    var n = $(id);
    if (n) n.textContent = location.origin;
  });

  /* ---------- 代码块复制按钮 ---------- */
  document.querySelectorAll('pre').forEach(function (pre) {
    if (pre.id === 'pLog') return;
    var code = pre.textContent;
    var b = document.createElement('button');
    b.className = 'copy';
    b.textContent = '复制';
    b.addEventListener('click', function () {
      navigator.clipboard.writeText(code).then(function () {
        b.textContent = '已复制';
        setTimeout(function () { b.textContent = '复制'; }, 1400);
      });
    });
    pre.appendChild(b);
  });

  /* ---------- 框架示例切换 ---------- */
  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      var key = tab.getAttribute('data-tab');
      document.querySelectorAll('.tab').forEach(function (t) {
        t.classList.toggle('on', t === tab);
      });
      document.querySelectorAll('.pane').forEach(function (p) {
        p.classList.toggle('on', p.getAttribute('data-pane') === key);
      });
    });
  });

  /* ---------- 组件演示 ---------- */
  if (window.CaptchaWidget && $('capDemo')) {
    CaptchaWidget.mount('#capDemo', {
      type: 'slider',
      level: 'hard',
      onSuccess: function (t) {
        log({ ok: true, token: t.slice(0, 16) + '…', note: '组件回调收到 token' });
      }
    });
  }

  function log(obj) {
    $('pLog').textContent = typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2);
  }

  function setStatus(el, text, type) {
    el.textContent = text;
    el.className = 'status' + (type ? ' ' + type : '');
  }

  function trimImages(body) {
    var copy = JSON.parse(JSON.stringify(body));
    ['image', 'pieceImage'].forEach(function (k) {
      if (copy[k]) copy[k] = String(copy[k]).slice(0, 40) + '…（PNG base64 已省略）';
    });
    return copy;
  }

  function post(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (b) { return { status: r.status, body: b }; });
    });
  }

  /* ---------- 渲染三种挑战 ---------- */
  function renderChallenge(c) {
    var wrap = $('pStageWrap');
    wrap.innerHTML = '';
    state.selected = [];

    if (c.type === 'char') {
      wrap.innerHTML =
        '<div class="row">' +
        '<img alt="captcha" src="' + c.image + '" style="border-radius:10px;border:1px solid var(--line)">' +
        '<input type="text" id="pAnswer" placeholder="输入 ' + c.length + ' 位字符" maxlength="' + c.length + '">' +
        '</div>';
      return;
    }

    var stage = document.createElement('div');
    stage.className = 'stage';
    stage.style.width = c.width + 'px';
    stage.style.maxWidth = '100%';

    if (c.type === 'slider') {
      stage.style.height = c.height + 'px';
      stage.innerHTML =
        '<img class="bg" src="' + c.image + '" alt="">' +
        '<img class="piece" id="pPiece" src="' + c.pieceImage + '" alt="" style="left:0;top:' + c.pieceY + 'px">';
      wrap.appendChild(stage);

      var range = document.createElement('input');
      range.type = 'range';
      range.min = 0;
      range.max = c.maxX;
      range.value = 0;
      range.id = 'pRange';
      range.addEventListener('input', function () {
        $('pPiece').style.left = range.value + 'px';
      });

      // 采集拖动轨迹，随 answer 一起提交给服务端复核
      state.traj = [];
      var startT = 0;
      function sample(e) {
        state.traj.push({
          x: Number(range.value),
          y: Math.round(e.clientY),
          t: Math.round(performance.now() - startT)
        });
      }
      range.addEventListener('pointerdown', function (e) {
        startT = performance.now();
        state.traj = [];
        sample(e);
      });
      range.addEventListener('pointermove', function (e) {
        if (startT) sample(e);
      });
      range.addEventListener('pointerup', function (e) {
        if (!startT) return;
        sample(e);
        startT = 0;
      });
      wrap.appendChild(range);
      return;
    }

    if (c.type === 'click') {
      stage.style.height = c.height + 'px';
      var tip = document.createElement('p');
      tip.className = 'muted';
      tip.innerHTML = '请点击所有 <b style="color:var(--accent)">' + c.prompt.label + '</b>（共 ' + c.prompt.count + ' 个）';
      wrap.appendChild(tip);

      c.items.forEach(function (it) {
        var s = document.createElement('span');
        s.className = 'ch';
        s.textContent = it.ch;
        s.style.left = it.x + 'px';
        s.style.top = it.y + 'px';
        s.style.fontSize = it.size + 'px';
        s.style.transform = 'translate(-50%,-50%) rotate(' + it.rot + 'deg)';
        s.addEventListener('click', function () {
          var i = state.selected.indexOf(it.ch);
          if (i >= 0) {
            state.selected.splice(i, 1);
            s.classList.remove('sel');
          } else {
            state.selected.push(it.ch);
            s.classList.add('sel');
          }
        });
        stage.appendChild(s);
      });
      wrap.appendChild(stage);
    }
  }

  function collectAnswer() {
    var c = state.challenge;
    if (c.type === 'char') {
      var el = $('pAnswer');
      return el ? el.value : '';
    }
    if (c.type === 'slider') {
      return { x: Number($('pRange').value), trajectory: state.traj || [] };
    }
    return state.selected.slice();
  }

  /* ---------- 交互 ---------- */
  $('btnNew').addEventListener('click', function () {
    setStatus($('pVerifyStatus'), '待提交', '');
    $('pTokenWrap').style.display = 'none';
    state.token = null;
    state.challenge = null;
    $('btnVerify').disabled = true;
    $('pStageWrap').innerHTML = '';
    setStatus($('pChallengeInfo'), '请求中…', '');

    post('/api/captcha/challenge', { type: $('pType').value, level: $('pLevel').value })
      .then(function (r) {
        log(trimImages(r.body));
        if (!r.body.ok) {
          setStatus($('pChallengeInfo'), r.body.message || '获取失败', 'err');
          return;
        }
        state.challenge = r.body;
        renderChallenge(r.body);
        $('btnVerify').disabled = false;
        setStatus($('pChallengeInfo'),
          'challengeId ' + r.body.challengeId.slice(0, 8) + '… · ' + r.body.expiresIn + 's 内有效 · 可错 ' + r.body.maxAttempts + ' 次', '');
      })
      .catch(function (e) {
        setStatus($('pChallengeInfo'), '网络错误', 'err');
        log(String(e));
      });
  });

  $('btnVerify').addEventListener('click', function () {
    if (!state.challenge) return;
    post('/api/captcha/verify', {
      challengeId: state.challenge.challengeId,
      answer: collectAnswer()
    }).then(function (r) {
      log(r.body);
      if (r.body.ok) {
        state.token = r.body.token;
        $('pToken').textContent = r.body.token;
        $('pTokenWrap').style.display = 'block';
        setStatus($('pVerifyStatus'), '校验通过，token ' + r.body.expiresIn + 's 内有效', 'ok');
        $('btnVerify').disabled = true;
      } else {
        var left = typeof r.body.remainingAttempts === 'number' ? '，还可错 ' + r.body.remainingAttempts + ' 次' : '';
        setStatus($('pVerifyStatus'), (r.body.message || r.body.error) + left, 'err');
        if (r.status === 410 || r.status === 429) $('btnVerify').disabled = true;
      }
    }).catch(function (e) {
      setStatus($('pVerifyStatus'), '网络错误', 'err');
      log(String(e));
    });
  });

  $('btnCall').addEventListener('click', function () {
    if (!state.token) return;
    fetch('/api/protected/data', { headers: { Authorization: 'Bearer ' + state.token } })
      .then(function (r) { return r.json(); })
      .then(log)
      .catch(function (e) { log(String(e)); });
  });

  $('btnIntrospect').addEventListener('click', function () {
    if (!state.token) return;
    fetch('/api/token/introspect', { headers: { Authorization: 'Bearer ' + state.token } })
      .then(function (r) { return r.json(); })
      .then(log)
      .catch(function (e) { log(String(e)); });
  });

  $('btnRevoke').addEventListener('click', function () {
    if (!state.token) return;
    fetch('/api/token/revoke', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + state.token }
    })
      .then(function (r) { return r.json(); })
      .then(function (b) {
        log(b);
        setStatus($('pVerifyStatus'), 'token 已注销，再调受保护接口会返回 401', 'err');
      })
      .catch(function (e) { log(String(e)); });
  });

  $('btnCopy').addEventListener('click', function () {
    if (!state.token) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(state.token).then(function () {
        setStatus($('pVerifyStatus'), 'token 已复制', 'ok');
      });
    }
  });
})();
