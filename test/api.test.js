'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { server, challenges, tokens, rates, sweeper } = require('../server');

let BASE = '';

before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  BASE = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  clearInterval(sweeper);
  server.close();
});

async function post(path, body, headers) {
  const r = await fetch(BASE + path, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
    body: JSON.stringify(body || {})
  });
  return { status: r.status, body: await r.json() };
}

async function get(path, headers) {
  const r = await fetch(BASE + path, { headers: headers || {} });
  return { status: r.status, body: await r.json(), headers: r.headers };
}

async function newChallenge(type, level) {
  const r = await post('/api/captcha/challenge', { type, level });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  return r.body;
}

// 人类轨迹：加减速、带停顿、y 轴抖动
function humanTraj(target) {
  const pts = [{ x: 0, y: 400, t: 0 }];
  let x = 0, t = 0;
  while (x < target) {
    x = Math.min(target, x + Math.max(2, (target - x) * (0.1 + Math.random() * 0.3)));
    t += 20 + Math.random() * 90;
    pts.push({ x, y: 400 + Math.round(Math.random() * 6 - 3), t: Math.round(t) });
  }
  return pts;
}

// 机器轨迹：匀速、等间隔、y 恒定
function botTraj(target) {
  const pts = [];
  for (let i = 0; i <= 20; i++) {
    pts.push({ x: Math.round(target * i / 20), y: 400, t: i * 16 });
  }
  return pts;
}

test('静态页面与安全响应头', async () => {
  for (const p of ['/', '/docs.html', '/captcha-demo.js', '/docs.js']) {
    const r = await fetch(BASE + p);
    assert.strictEqual(r.status, 200, p);
    assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
  }
});

test('字符题为 PNG 位图', async () => {
  const c = await newChallenge('char', 'hard');
  assert(c.image.startsWith('data:image/png;base64,'));
  assert.strictEqual(c.length, 6);
});

test('完整链路：判对拿 token，introspect / revoke 生效', async () => {
  const c = await newChallenge('char', 'hard');
  challenges.get(c.challengeId).answer.code = 'TESTAB'; // 测试注入已知答案

  const ok = await post('/api/captcha/verify', { challengeId: c.challengeId, answer: 'testab' });
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  const t = ok.body.token;

  const noAuth = await get('/api/protected/data');
  assert.strictEqual(noAuth.status, 401);

  const withAuth = await get('/api/protected/data', { Authorization: 'Bearer ' + t });
  assert.strictEqual(withAuth.status, 200);

  const intro = await get('/api/token/introspect', { Authorization: 'Bearer ' + t });
  assert.strictEqual(intro.body.active, true);
  assert(intro.body.expiresIn > 0 && intro.body.expiresIn <= 600);

  const rev = await post('/api/token/revoke', {}, { Authorization: 'Bearer ' + t });
  assert.strictEqual(rev.body.revoked, true);
  assert.strictEqual(tokens.has(t), false);

  const after1 = await get('/api/protected/data', { Authorization: 'Bearer ' + t });
  assert.strictEqual(after1.status, 401);
  const intro2 = await get('/api/token/introspect', { Authorization: 'Bearer ' + t });
  assert.strictEqual(intro2.body.active, false);
});

test('挑战一次性 + 错满 3 次作废', async () => {
  const c = await newChallenge('char', 'hard');
  challenges.get(c.challengeId).answer.code = 'ABC123';

  for (const left of [2, 1]) {
    const r = await post('/api/captcha/verify', { challengeId: c.challengeId, answer: 'ZZZZZZ' });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.body.remainingAttempts, left);
  }
  const third = await post('/api/captcha/verify', { challengeId: c.challengeId, answer: 'ZZZZZZ' });
  assert.strictEqual(third.body.remainingAttempts, 0);

  const gone = await post('/api/captcha/verify', { challengeId: c.challengeId, answer: 'ABC123' });
  assert.strictEqual(gone.status, 410);
});

test('过期挑战返回 410', async () => {
  const c = await newChallenge('char', 'easy');
  challenges.get(c.challengeId).expiresAt = Date.now() - 1000;
  const r = await post('/api/captcha/verify', { challengeId: c.challengeId, answer: 'AAAA' });
  assert.strictEqual(r.status, 410);
  assert.strictEqual(r.body.error, 'CHALLENGE_EXPIRED');
});

test('滑块：缺轨迹 / 机器轨迹被拒，人类轨迹通过', async () => {
  const c = await newChallenge('slider', 'hard');
  challenges.get(c.challengeId).answer.targetX = 100;

  const noTraj = await post('/api/captcha/verify', { challengeId: c.challengeId, answer: { x: 100 } });
  assert.strictEqual(noTraj.status, 400);
  assert.strictEqual(noTraj.body.error, 'TRAJECTORY_REQUIRED');

  const bot = await post('/api/captcha/verify', {
    challengeId: c.challengeId,
    answer: { x: 100, trajectory: botTraj(100) }
  });
  assert.strictEqual(bot.status, 400);
  assert.strictEqual(bot.body.error, 'TRAJECTORY_SUSPICIOUS');
  assert(bot.body.trajectoryScore < 55);

  const human = await post('/api/captcha/verify', {
    challengeId: c.challengeId,
    answer: { x: 100, trajectory: humanTraj(100) }
  });
  assert.strictEqual(human.status, 200, JSON.stringify(human.body));
  assert(human.body.token);
});

test('滑块底图与拼图均为 PNG，且响应不含目标坐标', async () => {
  const c = await newChallenge('slider', 'hell');
  assert(c.image.startsWith('data:image/png;base64,'));
  assert(c.pieceImage.startsWith('data:image/png;base64,'));
  const raw = JSON.stringify(c);
  assert(!raw.includes('targetX'));
  assert.strictEqual(c.trajectoryRequired, true);
});

test('点选题：答案错误返回 400', async () => {
  const c = await newChallenge('click', 'hard');
  assert.strictEqual(c.items.length, 10);
  assert.strictEqual(c.prompt.count, 3);
  const r = await post('/api/captcha/verify', { challengeId: c.challengeId, answer: ['天', '地'] });
  assert.strictEqual(r.status, 400);
});

test('非法类型与伪造 token', async () => {
  const bad = await post('/api/captcha/challenge', { type: 'nope' });
  assert.strictEqual(bad.status, 400);
  const forged = await get('/api/protected/data', { Authorization: 'Bearer deadbeef' });
  assert.strictEqual(forged.status, 401);
});

test('滑动窗口限流：单 IP 60 次/分钟', async () => {
  rates.set('127.0.0.1', Array.from({ length: 60 }, () => Date.now()));
  const r = await get('/api/health');
  assert.strictEqual(r.status, 429);
  assert.strictEqual(r.body.error, 'RATE_LIMITED');
  rates.clear();
  const ok = await get('/api/health');
  assert.strictEqual(ok.status, 200);
});
