(function(){
  'use strict';

  var DPR = Math.min(window.devicePixelRatio || 1, 2);
  function rand(a, b){ return a + Math.random() * (b - a); }
  function randInt(a, b){ return Math.floor(rand(a, b + 1)); }
  function pick(a){ return a[Math.floor(Math.random() * a.length)]; }
  function shuffle(a){
    for(var i = a.length - 1; i > 0; i--){
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function setupCanvas(canvas, w, h){
    canvas.width = Math.round(w * DPR);
    canvas.height = Math.round(h * DPR);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    return ctx;
  }

  function setStatus(el, text, type){
    el.textContent = text;
    el.className = 'status' + (type ? ' ' + type : '');
  }

  /* ==================== 安全策略：限时 + 失败锁定 ==================== */
  var SEC = { fails: 0, maxFails: 3, lockMs: 30000, lockedUntil: 0 };

  var lockBar = document.getElementById('lockBar');
  var lockText = document.getElementById('lockText');
  var secStat = document.getElementById('secStat');
  var gridEl = document.querySelector('.grid');
  var clockEls = {
    char: document.getElementById('charClock'),
    slide: document.getElementById('slideClock'),
    click: document.getElementById('clickClock')
  };
  var timers = {
    char:  { limit: 0, left: 0, armed: false, done: false, onExpire: null },
    slide: { limit: 0, left: 0, armed: false, done: false, onExpire: null },
    click: { limit: 0, left: 0, armed: false, done: false, onExpire: null }
  };
  var TIMER_KEYS = ['char', 'slide', 'click'];

  function isLocked(){ return SEC.lockedUntil > Date.now(); }

  function renderSecInfo(){
    secStat.textContent = '失败 ' + SEC.fails + '/' + SEC.maxFails;
  }

  function renderClock(k){
    var t = timers[k], el = clockEls[k];
    if(!t.limit || t.done || !t.armed){
      el.textContent = '';
      el.className = 'clock';
      return;
    }
    el.textContent = '剩 ' + t.left + 's';
    el.className = 'clock' + (t.left <= 8 ? ' danger' : (t.left <= 15 ? ' warn' : ''));
  }

  function resetTimer(k){
    var t = timers[k];
    t.limit = cfg().timeLimit;
    t.left = t.limit;
    t.armed = false;
    t.done = false;
    renderClock(k);
  }

  function armTimer(k){
    var t = timers[k];
    if(isLocked() || t.done || t.armed || !t.limit) return;
    t.armed = true;
    t.left = t.limit;
    renderClock(k);
  }

  function stopTimer(k){
    var t = timers[k];
    t.armed = false;
    t.done = true;
    renderClock(k);
  }

  function registerFail(){
    SEC.fails++;
    renderSecInfo();
    if(SEC.fails >= SEC.maxFails) lockOut();
  }

  function registerPass(){
    SEC.fails = 0;
    renderSecInfo();
  }

  function lockOut(){
    SEC.lockedUntil = Date.now() + SEC.lockMs;
    gridEl.classList.add('locked');
    lockBar.classList.add('show');
    TIMER_KEYS.forEach(function(k){
      timers[k].armed = false;
      timers[k].done = true;
      renderClock(k);
    });
    setStatus(charStatus, '已锁定', 'err');
    setStatus(slideStatus, '已锁定', 'err');
    setStatus(clickStatus, '已锁定', 'err');
    if(document.activeElement && document.activeElement.blur) document.activeElement.blur();
    updateLockBar();
  }

  function unlock(){
    SEC.lockedUntil = 0;
    SEC.fails = 0;
    gridEl.classList.remove('locked');
    lockBar.classList.remove('show');
    renderSecInfo();
    resetAll();
  }

  function updateLockBar(){
    var left = Math.max(0, Math.ceil((SEC.lockedUntil - Date.now()) / 1000));
    lockText.textContent = '失败次数过多（' + SEC.maxFails + ' 次），已锁定 ' + left + ' 秒，期间所有验证暂停';
  }

  setInterval(function(){
    if(SEC.lockedUntil){
      if(Date.now() >= SEC.lockedUntil) unlock();
      else updateLockBar();
      return;
    }
    TIMER_KEYS.forEach(function(k){
      var t = timers[k];
      if(!t.armed || t.done || !t.limit) return;
      t.left = Math.max(0, t.left - 1);
      renderClock(k);
      if(t.left === 0){
        t.armed = false;
        t.done = true;
        if(t.onExpire) t.onExpire();
      }
    });
  }, 1000);

  /* ==================== 难度配置 ==================== */
  var LEVELS = {
    easy: {
      name: '简单',
      charLen: 4, charFont: 30, charOverlap: 0.06, charRot: 0.18,
      charWarp: 1, charRipple: 0, charNoise: 60, charDissolve: 0,
      charDecoy: 0, charConfuse: false, charFontMix: false,
      sliderTol: 8, sliderPiece: 50, sliderGrain: 0.15, sliderCamou: 0,
      clickItems: 8, clickTargets: 2, clickRot: 0.15, clickSize: [24, 28],
      semMode: 'order',
      timeLimit: 0, trajMin: 0
    },
    hard: {
      name: '困难',
      charLen: 6, charFont: 33, charOverlap: 0.24, charRot: 0.55,
      charWarp: 4, charRipple: 2.5, charNoise: 220, charDissolve: 70,
      charDecoy: 3, charConfuse: true, charFontMix: true,
      sliderTol: 4, sliderPiece: 42, sliderGrain: 0.7, sliderCamou: 1,
      clickItems: 10, clickTargets: 3, clickRot: 0.5, clickSize: [22, 31],
      semMode: 'category',
      timeLimit: 45, trajMin: 55
    },
    hell: {
      name: '地狱',
      charLen: 6, charFont: 36, charOverlap: 0.34, charRot: 0.8,
      charWarp: 7, charRipple: 5, charNoise: 460, charDissolve: 150,
      charDecoy: 5, charConfuse: true, charFontMix: true,
      sliderTol: 2, sliderPiece: 36, sliderGrain: 1, sliderCamou: 2,
      clickItems: 12, clickTargets: 4, clickRot: 0.85, clickSize: [20, 35],
      semMode: 'category',
      timeLimit: 25, trajMin: 65
    }
  };

  var state = { level: 'hard' };
  function cfg(){ return LEVELS[state.level]; }

  /* ==================== 1. 图形字符验证码 ==================== */
  var CHAR_W = 220, CHAR_H = 68;
  var CHAR_BASE = 'ABCDEFGHJKLMNPQRSTUVWXY23456789';
  var CHAR_CONFUSE = '0O1I2Z5S6G8B';
  var FONTS = [
    'Georgia, "Times New Roman", serif',
    '"Arial Black", Impact, sans-serif',
    'Verdana, Geneva, sans-serif',
    '"Courier New", Courier, monospace',
    '"Times New Roman", serif'
  ];

  var charCv = document.getElementById('charCanvas');
  var charCtx = setupCanvas(charCv, CHAR_W, CHAR_H);
  var charInput = document.getElementById('charInput');
  var charStatus = document.getElementById('charStatus');
  var charHint = document.getElementById('charHint');
  var charCheckBtn = document.getElementById('charCheck');
  var charCode = '';

  function charPool(c){
    return c.charConfuse ? CHAR_BASE + CHAR_CONFUSE : CHAR_BASE;
  }

  // 把单个字符渲染到离屏画布，方便后面做条纹形变
  function makeSprite(ch, size, font, color){
    var pad = Math.round(size * 0.4);
    var probe = document.createElement('canvas').getContext('2d');
    probe.font = font;
    var w = Math.ceil(probe.measureText(ch).width) + pad * 2;
    var h = Math.ceil(size * 1.3) + pad;
    var c = document.createElement('canvas');
    c.width = Math.round(w * DPR);
    c.height = Math.round(h * DPR);
    var g = c.getContext('2d');
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(ch, w / 2, h / 2);
    return { canvas: c, w: w, h: h };
  }

  // 竖条正弦错位 = 波浪扭曲
  function drawWarped(g, sprite, dx, dy, amp, freq){
    var sw = sprite.w, sh = sprite.h, strip = 2, phase = rand(0, Math.PI * 2);
    for(var sx = 0; sx < sw; sx += strip){
      var w = Math.min(strip, sw - sx);
      var off = amp ? Math.sin((sx / sw) * Math.PI * 2 * freq + phase) * amp : 0;
      g.drawImage(
        sprite.canvas,
        Math.round(sx * DPR), 0, Math.round(w * DPR), Math.round(sh * DPR),
        dx + sx, dy + off, w, sh
      );
    }
  }

  function drawCharCaptcha(){
    var c = cfg();
    var chars = charPool(c);
    charCode = Array.from({ length: c.charLen }, function(){ return pick(chars); }).join('');

    var ctx = charCtx;
    ctx.clearRect(0, 0, CHAR_W, CHAR_H);

    // 背景
    var bg = ctx.createLinearGradient(0, 0, CHAR_W, CHAR_H);
    bg.addColorStop(0, 'hsl(' + randInt(200, 240) + ',32%,' + randInt(9, 14) + '%)');
    bg.addColorStop(1, 'hsl(' + randInt(200, 260) + ',30%,' + randInt(14, 20) + '%)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CHAR_W, CHAR_H);
    for(var i = 0; i < 40; i++){
      ctx.fillStyle = 'hsla(' + randInt(180, 300) + ',40%,60%,' + rand(.03, .09).toFixed(2) + ')';
      ctx.fillRect(rand(0, CHAR_W), rand(0, CHAR_H), rand(4, 20), 1);
    }

    // 字符层（先画到离屏，再整体波纹）
    var layer = document.createElement('canvas');
    layer.width = Math.round(CHAR_W * DPR);
    layer.height = Math.round(CHAR_H * DPR);
    var lc = layer.getContext('2d');
    lc.setTransform(DPR, 0, 0, DPR, 0, 0);

    // 干扰字符（半透明假字）
    for(var d = 0; d < c.charDecoy; d++){
      var dSize = randInt(20, 34);
      var dSprite = makeSprite(
        pick(charPool(c)), dSize,
        '700 ' + dSize + 'px ' + pick(FONTS),
        'hsla(' + randInt(150, 320) + ',70%,75%,.22)'
      );
      drawWarped(lc, dSprite, rand(-10, CHAR_W - 40), rand(-6, CHAR_H - 40), c.charWarp * .6, 2);
    }

    var adv = c.charFont * (1 - c.charOverlap);
    var totalW = c.charFont + adv * (c.charLen - 1);
    var x = (CHAR_W - totalW) / 2;

    for(var k = 0; k < charCode.length; k++){
      var size = Math.round(c.charFont + rand(-3, 2));
      var font = '700 ' + size + 'px ' + (c.charFontMix ? pick(FONTS) : FONTS[0]);
      var color = 'hsl(' + randInt(150, 320) + ',88%,' + randInt(68, 86) + '%)';
      var sprite = makeSprite(charCode[k], size, font, color);
      lc.save();
      lc.translate(x + sprite.w / 2, CHAR_H / 2 + rand(-4, 4));
      lc.rotate(rand(-c.charRot, c.charRot));
      drawWarped(lc, sprite, -sprite.w / 2, -sprite.h / 2, c.charWarp, rand(1.2, 3));
      lc.restore();
      x += adv;
    }

    // 整体横向波纹
    if(c.charRipple > 0){
      var phase = rand(0, Math.PI * 2);
      var strip = 3;
      for(var sx = 0; sx < CHAR_W; sx += strip){
        var w2 = Math.min(strip, CHAR_W - sx);
        var off = Math.sin((sx / CHAR_W) * Math.PI * 3 + phase) * c.charRipple;
        ctx.drawImage(
          layer,
          Math.round(sx * DPR), 0, Math.round(w2 * DPR), layer.height,
          sx, off, w2, CHAR_H
        );
      }
    } else {
      ctx.drawImage(layer, 0, 0, CHAR_W, CHAR_H);
    }

    // 溶解：用背景色小块啃掉笔画
    for(var m = 0; m < c.charDissolve; m++){
      ctx.fillStyle = 'hsla(' + randInt(200, 240) + ',30%,' + randInt(8, 18) + '%,' + rand(.55, .95).toFixed(2) + ')';
      ctx.fillRect(rand(0, CHAR_W), rand(0, CHAR_H), rand(2, 5), rand(2, 4));
    }

    // 干扰曲线
    var lines = state.level === 'easy' ? 3 : (state.level === 'hard' ? 6 : 9);
    for(var l = 0; l < lines; l++){
      ctx.strokeStyle = 'hsla(' + randInt(150, 320) + ',80%,72%,' + rand(.28, .6).toFixed(2) + ')';
      ctx.lineWidth = rand(.8, 2.2);
      ctx.beginPath();
      ctx.moveTo(rand(-10, 20), rand(0, CHAR_H));
      ctx.bezierCurveTo(
        rand(0, CHAR_W), rand(0, CHAR_H),
        rand(0, CHAR_W), rand(0, CHAR_H),
        rand(CHAR_W - 20, CHAR_W + 10), rand(0, CHAR_H)
      );
      ctx.stroke();
    }

    // 噪点
    for(var n = 0; n < c.charNoise; n++){
      ctx.fillStyle = 'hsla(' + randInt(140, 320) + ',80%,' + randInt(60, 90) + '%,' + rand(.1, .5).toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(rand(0, CHAR_W), rand(0, CHAR_H), rand(.3, 1.4), 0, Math.PI * 2);
      ctx.fill();
    }

    charInput.maxLength = c.charLen;
    charInput.style.width = (c.charLen * 22 + 26) + 'px';
  }

  function checkChar(){
    var val = charInput.value.trim().toUpperCase();
    if(!val){
      setStatus(charStatus, '请先输入验证码', 'err');
      return;
    }
    if(val === charCode){
      stopTimer('char');
      registerPass();
      setStatus(charStatus, '验证通过', 'ok');
      charCheckBtn.disabled = true;
      charInput.disabled = true;
    } else {
      registerFail();
      if(isLocked()) return;
      setStatus(charStatus, '验证码错误，已换新一张', 'err');
      charInput.value = '';
      drawCharCaptcha();
    }
  }

  function resetChar(){
    charInput.value = '';
    charInput.disabled = false;
    charCheckBtn.disabled = false;
    setStatus(charStatus, '请输入图中字符', '');
    charHint.textContent = cfg().charLen + ' 位字符 · 波浪扭曲 + ' +
      Math.round(cfg().charOverlap * 100) + '% 重叠 · ' +
      (cfg().timeLimit ? '限时 ' + cfg().timeLimit + 's · ' : '') + '点击图片可刷新';
    resetTimer('char');
    drawCharCaptcha();
  }

  charCv.addEventListener('click', resetChar);
  document.getElementById('charRefresh').addEventListener('click', resetChar);
  charCheckBtn.addEventListener('click', checkChar);
  charInput.addEventListener('keydown', function(e){ if(e.key === 'Enter') checkChar(); });
  charInput.addEventListener('focus', function(){ armTimer('char'); });
  charInput.addEventListener('input', function(){ armTimer('char'); });

  /* ==================== 2. 滑块拼图验证码 ==================== */
  var SW = 320, SH = 180, PIECE_Y = 58;
  var slideCv = document.getElementById('slideCanvas');
  var sCtx = setupCanvas(slideCv, SW, SH);
  var track = document.getElementById('track');
  var thumb = document.getElementById('thumb');
  var trackFill = document.getElementById('trackFill');
  var trackLabel = document.getElementById('trackLabel');
  var slideStatus = document.getElementById('slideStatus');
  var slideHint = document.getElementById('slideHint');

  var scene = null;
  var pw = 50, knob = 10, targetX = 0, pieceX = 0, maxPieceX = 0;
  var dragging = false, solved = false;
  var dragStartClientX = 0, dragStartPieceX = 0;
  var traj = [];

  function makeScene(){
    var c = document.createElement('canvas');
    c.width = Math.round(SW * DPR);
    c.height = Math.round(SH * DPR);
    var g = c.getContext('2d');
    g.setTransform(DPR, 0, 0, DPR, 0, 0);

    var h = randInt(0, 359);
    var sky = g.createLinearGradient(0, 0, 0, SH);
    sky.addColorStop(0, 'hsl(' + h + ',68%,50%)');
    sky.addColorStop(.6, 'hsl(' + ((h + 35) % 360) + ',80%,66%)');
    sky.addColorStop(1, 'hsl(' + ((h + 55) % 360) + ',85%,76%)');
    g.fillStyle = sky;
    g.fillRect(0, 0, SW, SH);

    g.beginPath();
    g.arc(rand(50, SW - 50), rand(34, 66), rand(13, 20), 0, Math.PI * 2);
    g.fillStyle = 'hsla(' + ((h + 190) % 360) + ',100%,92%,.92)';
    g.fill();

    for(var i = 0; i < 4; i++){
      var cx = rand(0, SW), cy = rand(24, 92), r = rand(10, 24);
      g.fillStyle = 'rgba(255,255,255,.3)';
      g.beginPath();
      g.ellipse(cx, cy, r, r * .55, 0, 0, Math.PI * 2);
      g.ellipse(cx + r * .75, cy + 3, r * .7, r * .42, 0, 0, Math.PI * 2);
      g.fill();
    }

    for(var l = 0; l < 3; l++){
      var baseY = SH - 22 - l * 16;
      g.beginPath();
      g.moveTo(0, SH);
      var x = 0, y = baseY;
      g.lineTo(0, y);
      while(x < SW){
        x += rand(16, 42);
        y = baseY - rand(6, 44);
        g.lineTo(Math.min(x, SW), y);
      }
      g.lineTo(SW, SH);
      g.closePath();
      g.fillStyle = 'hsl(' + ((h + 185 + l * 22) % 360) + ',52%,' + (20 + l * 10) + '%)';
      g.fill();
    }

    for(var w = 0; w < 6; w++){
      var yy = SH - rand(4, 34);
      g.strokeStyle = 'rgba(255,255,255,' + rand(.08, .2).toFixed(2) + ')';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, yy);
      g.bezierCurveTo(SW / 3, yy + rand(-6, 6), SW * 2 / 3, yy + rand(-6, 6), SW, yy);
      g.stroke();
    }

    // 底纹颗粒，保证缺口附近有可辨识细节
    for(var p = 0; p < 1400; p++){
      g.fillStyle = 'rgba(255,255,255,' + rand(.02, .1).toFixed(3) + ')';
      g.fillRect(rand(0, SW), rand(0, SH), 1, 1);
    }
    return c;
  }

  function piecePath(g, x, y, w, h, r){
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + w, y);
    g.lineTo(x + w, y + h / 2 - r);
    g.arc(x + w, y + h / 2, r, -Math.PI / 2, Math.PI / 2);
    g.lineTo(x + w, y + h);
    g.lineTo(x, y + h);
    g.closePath();
  }

  function drawSlider(){
    sCtx.clearRect(0, 0, SW, SH);
    sCtx.drawImage(scene, 0, 0, SW, SH);

    // 缺口
    sCtx.save();
    piecePath(sCtx, targetX, PIECE_Y, pw, pw, knob);
    sCtx.fillStyle = 'rgba(3,7,15,.55)';
    sCtx.fill();
    sCtx.strokeStyle = 'rgba(255,255,255,.18)';
    sCtx.lineWidth = 1;
    sCtx.stroke();
    sCtx.restore();

    // 拼图块
    sCtx.save();
    piecePath(sCtx, pieceX, PIECE_Y, pw, pw, knob);
    sCtx.clip();
    sCtx.drawImage(scene, 0, 0, SW, SH);
    sCtx.restore();

    sCtx.save();
    piecePath(sCtx, pieceX, PIECE_Y, pw, pw, knob);
    sCtx.strokeStyle = solved ? 'rgba(110,231,183,.95)' : 'rgba(255,255,255,.85)';
    sCtx.lineWidth = 1.4;
    sCtx.stroke();
    sCtx.restore();

    var c = cfg();

    // 迷彩斜纹：让拼图边缘和背景混在一起
    if(c.sliderCamou > 0){
      sCtx.save();
      sCtx.globalAlpha = Math.min(.16, .07 * c.sliderCamou);
      sCtx.strokeStyle = '#ffffff';
      sCtx.lineWidth = 5;
      for(var i = -SH; i < SW + SH; i += 14){
        sCtx.beginPath();
        sCtx.moveTo(i, 0);
        sCtx.lineTo(i + SH, SH);
        sCtx.stroke();
      }
      sCtx.restore();
    }

    // 强噪点
    var grain = Math.round(120 + c.sliderGrain * 420);
    for(var n = 0; n < grain; n++){
      sCtx.fillStyle = 'rgba(' + randInt(0, 255) + ',' + randInt(0, 255) + ',' + randInt(0, 255) + ',' + rand(.05, .2).toFixed(2) + ')';
      sCtx.fillRect(rand(0, SW), rand(0, SH), 1, 1);
    }

    if(solved){
      sCtx.fillStyle = 'rgba(6,35,26,.45)';
      sCtx.fillRect(0, 0, SW, SH);
      sCtx.fillStyle = '#6ee7b7';
      sCtx.font = '600 18px -apple-system, "PingFang SC", sans-serif';
      sCtx.textAlign = 'center';
      sCtx.textBaseline = 'middle';
      sCtx.fillText('验证通过 ✓', SW / 2, SH / 2);
    }
  }

  function travelPx(){
    var t = track.getBoundingClientRect().width;
    var th = thumb.getBoundingClientRect().width;
    return Math.max(1, t - th);
  }

  function setPiece(v){
    pieceX = Math.max(0, Math.min(maxPieceX, v));
    var p = maxPieceX ? pieceX / maxPieceX : 0;
    var travel = travelPx();
    thumb.style.transform = 'translateX(' + (p * travel) + 'px)';
    trackFill.style.width = (p * travel + thumb.offsetWidth) + 'px';
    drawSlider();
  }

  /* ---------- 轨迹反机器人检测 ---------- */
  function avg(a){
    if(!a.length) return 0;
    var s = 0;
    for(var i = 0; i < a.length; i++) s += a[i];
    return s / a.length;
  }

  function sdOf(a){
    if(a.length < 2) return 0;
    var m = avg(a), s = 0;
    for(var i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m);
    return Math.sqrt(s / a.length);
  }

  // 人类拖动：采样密、耗时长、速度有加减速（变异系数大）、带细微停顿
  // 脚本拖动：一步到位、匀速直线、时间戳间隔均匀
  function analyzeTraj(s){
    var n = s.length;
    var score = 100, reasons = [];

    if(n < 4) return { ok: false, score: 12, reason: '采样点过少，疑似脚本直接置位' };

    var dur = s[n - 1].t - s[0].t;
    if(dur < 200){ score -= 45; reasons.push('拖动过快'); }

    var speeds = [], pauses = 0, jump = false;
    for(var i = 1; i < n; i++){
      var dt = s[i].t - s[i - 1].t;
      var dx = Math.abs(s[i].x - s[i - 1].x);
      if(dt > 70) pauses++;
      if(dt > 0 && dt < 16 && dx > 60) jump = true;
      speeds.push(dx / Math.max(dt, 1) * 1000);
    }

    var mean = avg(speeds);
    var cv = mean > 0 ? sdOf(speeds) / mean : 0;
    if(cv < 0.22){ score -= 38; reasons.push('速度过于匀速'); }
    else if(cv < 0.35){ score -= 12; }

    if(pauses === 0) score -= 8;

    var ysd = sdOf(s.map(function(p){ return p.y; }));
    if(ysd < 0.8) score -= 12;

    if(jump){ score -= 40; reasons.push('出现瞬间跳变'); }

    score = Math.max(0, Math.min(100, Math.round(score)));
    return { ok: score >= cfg().trajMin, score: score, reason: reasons.join('、'), cv: cv };
  }

  function checkSlide(){
    var verdict = analyzeTraj(traj);

    // 先判轨迹，再判对齐
    if(!verdict.ok){
      registerFail();
      if(isLocked()) return;
      setStatus(slideStatus, '轨迹异常（可信度 ' + verdict.score + '%）：' +
        (verdict.reason || '疑似脚本拖动') + '，请用鼠标手动拖动', 'err');
      track.classList.add('shake');
      setTimeout(function(){ track.classList.remove('shake'); }, 340);
      setTimeout(function(){ if(!solved) setPiece(0); }, 320);
      return;
    }

    if(Math.abs(pieceX - targetX) <= cfg().sliderTol){
      solved = true;
      stopTimer('slide');
      registerPass();
      setStatus(slideStatus, '验证通过 · 轨迹可信度 ' + verdict.score + '%', 'ok');
      track.classList.add('done');
      trackLabel.textContent = '验证通过';
      thumb.textContent = '✓';
      drawSlider();
    } else {
      registerFail();
      if(isLocked()) return;
      setStatus(slideStatus, '没对上，差 ' + Math.round(Math.abs(pieceX - targetX)) + 'px，再来一次', 'err');
      track.classList.add('shake');
      setTimeout(function(){ track.classList.remove('shake'); }, 340);
      setTimeout(function(){ if(!solved) setPiece(0); }, 320);
    }
  }

  function resetSlide(){
    var c = cfg();
    solved = false;
    dragging = false;
    traj = [];
    pw = c.sliderPiece;
    knob = Math.round(pw * 0.2);
    maxPieceX = SW - pw - knob;
    scene = makeScene();
    targetX = rand(56, maxPieceX - 8);
    track.classList.remove('done', 'shake');
    trackLabel.textContent = '向右拖动滑块';
    thumb.textContent = '→';
    setStatus(slideStatus, '尚未验证', '');
    slideHint.textContent = '容差 ±' + c.sliderTol + 'px · 拼图 ' + pw + 'px · 迷彩干扰 · ' +
      (c.timeLimit ? '限时 ' + c.timeLimit + 's' : '不限时');
    resetTimer('slide');
    setPiece(0);
  }

  track.addEventListener('pointerdown', function(e){
    if(solved || isLocked()) return;
    armTimer('slide');
    dragging = true;
    track.setPointerCapture(e.pointerId);
    dragStartClientX = e.clientX;
    dragStartPieceX = pieceX;
    traj = [{ x: pieceX, y: e.clientY, t: performance.now() }];
  });

  track.addEventListener('pointermove', function(e){
    if(!dragging) return;
    var scale = maxPieceX / travelPx();
    setPiece(dragStartPieceX + (e.clientX - dragStartClientX) * scale);
    if(traj.length < 600) traj.push({ x: pieceX, y: e.clientY, t: performance.now() });
  });

  function endDrag(e){
    if(!dragging) return;
    dragging = false;
    if(e) traj.push({ x: pieceX, y: e.clientY, t: performance.now() });
    // 只是点了一下没拖动，不算一次失败
    if(pieceX < 1 && traj.length < 4) return;
    checkSlide();
  }
  track.addEventListener('pointerup', endDrag);
  track.addEventListener('pointercancel', endDrag);
  document.getElementById('slideRefresh').addEventListener('click', resetSlide);
  window.addEventListener('resize', function(){ setPiece(pieceX); });

  /* ==================== 3. 点选文字验证码 ==================== */
  var CW = 320;
  var clickCv = document.getElementById('clickCanvas');
  var cCtx = setupCanvas(clickCv, CW, 200);
  var clickPrompt = document.getElementById('clickPrompt');
  var clickStatus = document.getElementById('clickStatus');
  var clickHint = clickPrompt;

  var CATS = [
    { key: 'animal', label: '动物', chars: '猫狗鸟鱼虫马羊猴牛虎兔龙鸡鸭鹅象鹿狼熊蜂蚁蛇' },
    { key: 'plant', label: '植物', chars: '花草树木竹叶松柳莲梅兰菊稻麦荷藤' },
    { key: 'nature', label: '自然', chars: '云雨雪风雷电雾霜山河海日月星天' }
  ];

  var items = [];
  var targets = [];
  var clickTargets = [];
  var step = 0;
  var clickSolved = false;
  var canvasH = 200;

  function drawClick(){
    cCtx.clearRect(0, 0, CW, canvasH);
    var bg = cCtx.createLinearGradient(0, 0, CW, canvasH);
    bg.addColorStop(0, 'hsl(' + randInt(210, 240) + ',35%,' + randInt(8, 12) + '%)');
    bg.addColorStop(1, 'hsl(' + randInt(210, 260) + ',32%,' + randInt(13, 18) + '%)');
    cCtx.fillStyle = bg;
    cCtx.fillRect(0, 0, CW, canvasH);

    for(var i = 0; i < 500; i++){
      cCtx.fillStyle = 'hsla(' + randInt(160, 320) + ',65%,70%,' + rand(.03, .13).toFixed(2) + ')';
      cCtx.fillRect(rand(0, CW), rand(0, canvasH), 1.2, 1.2);
    }

    // 底噪笔画，干扰图像识别
    for(var s = 0; s < 6; s++){
      cCtx.strokeStyle = 'hsla(' + randInt(180, 300) + ',70%,80%,.08)';
      cCtx.lineWidth = rand(.8, 2);
      cCtx.beginPath();
      cCtx.moveTo(rand(0, CW), rand(0, canvasH));
      cCtx.bezierCurveTo(rand(0, CW), rand(0, canvasH), rand(0, CW), rand(0, canvasH), rand(0, CW), rand(0, canvasH));
      cCtx.stroke();
    }

    items.forEach(function(it){
      cCtx.save();
      cCtx.translate(it.x, it.y);
      cCtx.rotate(it.rot);
      cCtx.font = '700 ' + it.size + 'px ' + it.font;
      cCtx.textAlign = 'center';
      cCtx.textBaseline = 'middle';
      cCtx.fillStyle = it.clicked ? '#6ee7b7' : 'hsla(' + it.hue + ',55%,' + it.light + '%,' + it.alpha + ')';
      cCtx.shadowColor = it.clicked ? 'rgba(110,231,183,.85)' : 'rgba(0,0,0,.6)';
      cCtx.shadowBlur = it.clicked ? 12 : 5;
      cCtx.fillText(it.ch, 0, 0);
      cCtx.restore();

      if(it.clicked){
        cCtx.save();
        cCtx.strokeStyle = 'rgba(110,231,183,.95)';
        cCtx.lineWidth = 1.5;
        cCtx.beginPath();
        cCtx.arc(it.x, it.y, it.size * .72, 0, Math.PI * 2);
        cCtx.stroke();
        cCtx.restore();
      }
    });

    if(clickSolved){
      cCtx.fillStyle = 'rgba(6,35,26,.45)';
      cCtx.fillRect(0, 0, CW, canvasH);
      cCtx.fillStyle = '#6ee7b7';
      cCtx.font = '600 18px -apple-system, "PingFang SC", sans-serif';
      cCtx.textAlign = 'center';
      cCtx.textBaseline = 'middle';
      cCtx.fillText('验证通过 ✓', CW / 2, canvasH / 2);
    }
  }

  function buildItems(n, targetCount){
    var targetCat = pick(CATS);
    var others = CATS.filter(function(c){ return c.key !== targetCat.key; });
    var pool = shuffle(targetCat.chars.split('')).slice(0, targetCount);
    var distract = [];
    others.forEach(function(c){ distract = distract.concat(c.chars.split('')); });
    distract = shuffle(distract).slice(0, n - targetCount);

    var all = pool.map(function(ch){ return { ch: ch, real: true }; })
      .concat(distract.map(function(ch){ return { ch: ch, real: false }; }));
    return { list: shuffle(all), cat: targetCat };
  }

  function resetClick(){
    var c = cfg();
    clickSolved = false;
    step = 0;

    var built = buildItems(c.clickItems, c.clickTargets);
    var rows = Math.ceil(c.clickItems / 4);
    canvasH = rows * 78;
    cCtx = setupCanvas(clickCv, CW, canvasH);

    var colW = CW / 4, rowH = canvasH / rows;

    items = built.list.map(function(o, i){
      var col = i % 4, row = Math.floor(i / 4);
      return {
        ch: o.ch,
        x: col * colW + colW / 2 + rand(-10, 10),
        y: row * rowH + rowH / 2 + rand(-12, 12),
        rot: rand(-c.clickRot, c.clickRot),
        size: randInt(c.clickSize[0], c.clickSize[1]),
        hue: randInt(160, 300),
        light: randInt(72, 90),
        alpha: rand(0.55, 1).toFixed(2),
        font: c.charFontMix ? pick(FONTS) : FONTS[0],
        clicked: false,
        real: o.real
      };
    });

    clickTargets = items.filter(function(it){ return it.real; });
    targets = clickTargets.map(function(it){ return it.ch; });

    if(c.semMode === 'order'){
      clickPrompt.innerHTML = '请依次点击：<b>' + targets[0] + '</b>' +
        (targets[1] ? ' → <b>' + targets[1] + '</b>' : '');
    } else {
      clickPrompt.innerHTML = '请点击图中所有 <em>' + built.cat.label + '</em>（共 ' + clickTargets.length + ' 个）';
    }

    setStatus(clickStatus, '已选 0 / ' + clickTargets.length, '');
    resetTimer('click');
    drawClick();
  }

  function toLocal(e){
    var r = clickCv.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (CW / r.width),
      y: (e.clientY - r.top) * (canvasH / r.height)
    };
  }

  clickCv.addEventListener('click', function(e){
    if(clickSolved || isLocked()) return;
    armTimer('click');
    var p = toLocal(e);
    var hit = null, best = 1e9;

    items.forEach(function(it){
      var d = Math.hypot(it.x - p.x, it.y - p.y);
      if(d < it.size * 0.75 && d < best){ best = d; hit = it; }
    });
    if(!hit) return;

    var picked = items.filter(function(it){ return it.clicked; }).length;

    if(hit.real && !hit.clicked){
      hit.clicked = true;
      picked++;
      if(picked >= clickTargets.length){
        clickSolved = true;
        stopTimer('click');
        registerPass();
        setStatus(clickStatus, '验证通过', 'ok');
      } else {
        setStatus(clickStatus, '已选 ' + picked + ' / ' + clickTargets.length + '，继续找', '');
      }
      drawClick();
    } else if(hit.clicked){
      setStatus(clickStatus, '这个已经选过了', 'err');
    } else {
      registerFail();
      if(isLocked()) return;
      setStatus(clickStatus, '「' + hit.ch + '」不是目标，重新开始', 'err');
      items.forEach(function(it){ it.clicked = false; });
      drawClick();
    }
  });

  document.getElementById('clickRefresh').addEventListener('click', resetClick);

  /* ---------- 超时处理 ---------- */
  timers.char.onExpire = function(){
    setStatus(charStatus, '超时，已换新一张', 'err');
    registerFail();
    if(isLocked()) return;
    charInput.value = '';
    drawCharCaptcha();
    resetTimer('char');
  };

  timers.slide.onExpire = function(){
    registerFail();
    if(isLocked()) return;
    resetSlide();
    setStatus(slideStatus, '超时，已换新一张', 'err');
  };

  timers.click.onExpire = function(){
    registerFail();
    if(isLocked()) return;
    resetClick();
    setStatus(clickStatus, '超时，已换新一张', 'err');
  };

  /* ==================== 难度切换 ==================== */
  var levelBar = document.getElementById('levelBar');
  var lbTip = document.getElementById('lbTip');

  function applyLevelTip(){
    var c = cfg();
    lbTip.textContent = c.charLen + ' 位字符 · 滑块容差 ±' + c.sliderTol + 'px · ' +
      c.clickItems + ' 字选 ' + c.clickTargets + ' 个 · ' +
      (c.timeLimit ? '限时 ' + c.timeLimit + 's' : '不限时');
  }

  function resetAll(){
    SEC.fails = 0;
    renderSecInfo();
    resetChar();
    resetSlide();
    resetClick();
    applyLevelTip();
  }

  levelBar.addEventListener('click', function(e){
    var btn = e.target.closest('.chip');
    if(!btn || isLocked()) return;
    state.level = btn.dataset.level;
    Array.prototype.forEach.call(levelBar.querySelectorAll('.chip'), function(b){
      b.classList.toggle('active', b === btn);
    });
    resetAll();
  });

  Array.prototype.forEach.call(levelBar.querySelectorAll('.chip'), function(b){
    b.classList.toggle('active', b.dataset.level === state.level);
  });

  resetAll();

})();
