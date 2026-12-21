'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { createChallenge, checkAnswer, token } = require('./lib/captcha');
const trajectory = require('./lib/trajectory');

const PORT = Number(process.env.PORT || 8000);
const HOST = '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

const CHALLENGE_TTL_MS = 120 * 1000;   // 挑战 2 分钟有效，一次性
const TOKEN_TTL_MS = 10 * 60 * 1000;   // 访问令牌 10 分钟有效
const MAX_ATTEMPTS = 3;                // 单个挑战最多试错 3 次
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = 60;                   // 单 IP 每分钟 60 次 API 请求（滑动窗口）

const challenges = new Map(); // id -> {type, answer, expiresAt, attempts, used}
const tokens = new Map();     // token -> {createdAt, expiresAt}
const rates = new Map();      // ip -> number[]（窗口内时间戳）

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY'
};

function send(res, status, body, headers) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  }, SECURITY_HEADERS, headers || {}));
  res.end(payload);
}

function fail(res, status, error, message, extra) {
  send(res, status, Object.assign({ ok: false, error, message }, extra || {}));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let data = '';
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 32 * 1024) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch (e) { reject(new Error('INVALID_JSON')); }
    });
    req.on('error', reject);
  });
}

function clientIp(req) {
  return (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
}

function rateLimited(ip) {
  const now = Date.now();
  const list = (rates.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
  if (list.length >= RATE_MAX) {
    rates.set(ip, list);
    return true;
  }
  list.push(now);
  rates.set(ip, list);
  return false;
}

function issueToken() {
  const t = token(24);
  tokens.set(t, { createdAt: Date.now(), expiresAt: Date.now() + TOKEN_TTL_MS });
  return t;
}

function tokenRecord(t) {
  const rec = t && tokens.get(t);
  if (!rec) return null;
  if (rec.expiresAt < Date.now()) {
    tokens.delete(t);
    return null;
  }
  return rec;
}

function bearer(req) {
  const auth = String(req.headers.authorization || '');
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
}

async function handleApi(req, res, pathname) {
  if (rateLimited(clientIp(req))) {
    return fail(res, 429, 'RATE_LIMITED', '请求过于频繁，请稍后再试');
  }

  if (pathname === '/api/health' && req.method === 'GET') {
    return send(res, 200, { ok: true, time: new Date().toISOString() });
  }

  if (pathname === '/api/captcha/challenge' && req.method === 'POST') {
    let body;
    try { body = await readBody(req); } catch (e) {
      return fail(res, 400, 'INVALID_JSON', '请求体必须是 JSON');
    }
    const type = String(body.type || 'char');
    const level = String(body.level || 'hard');
    const created = createChallenge(type, level);
    if (!created) {
      return fail(res, 400, 'UNKNOWN_TYPE', 'type 仅支持 char / slider / click');
    }
    const id = token(16);
    challenges.set(id, {
      type,
      answer: created.answer,
      attempts: 0,
      used: false,
      expiresAt: Date.now() + CHALLENGE_TTL_MS
    });
    return send(res, 200, Object.assign({
      ok: true,
      challengeId: id,
      type,
      level,
      expiresIn: CHALLENGE_TTL_MS / 1000,
      maxAttempts: MAX_ATTEMPTS
    }, created.payload));
  }

  if (pathname === '/api/captcha/verify' && req.method === 'POST') {
    let body;
    try { body = await readBody(req); } catch (e) {
      return fail(res, 400, 'INVALID_JSON', '请求体必须是 JSON');
    }
    const id = String(body.challengeId || '');
    const c = challenges.get(id);
    if (!c || c.used) {
      return fail(res, 410, 'CHALLENGE_GONE', '挑战不存在或已使用，请重新获取');
    }
    if (c.expiresAt < Date.now()) {
      challenges.delete(id);
      return fail(res, 410, 'CHALLENGE_EXPIRED', '挑战已过期，请重新获取');
    }
    if (c.attempts >= MAX_ATTEMPTS) {
      return fail(res, 429, 'CHALLENGE_LOCKED', '试错次数过多，请重新获取挑战');
    }

    // 滑块：先复核拖动轨迹，再比对坐标，顺序与前端演示一致
    if (c.type === 'slider' && c.answer.trajMin > 0) {
      const traj = body.answer && body.answer.trajectory;
      if (!Array.isArray(traj) || traj.length < 4) {
        return fail(res, 400, 'TRAJECTORY_REQUIRED', '滑块校验需要携带拖动轨迹 answer.trajectory');
      }
      const v = trajectory.verify(traj, c.answer.trajMin);
      if (!v.pass) {
        c.attempts++;
        const left = MAX_ATTEMPTS - c.attempts;
        if (left <= 0) c.used = true;
        return fail(res, 400, 'TRAJECTORY_SUSPICIOUS',
          '拖动轨迹异常：' + (v.reason || '疑似脚本') + '，请手动拖动',
          { trajectoryScore: v.score, remainingAttempts: Math.max(0, left) });
      }
    }

    c.attempts++;
    if (!checkAnswer(c, body.answer)) {
      const left = MAX_ATTEMPTS - c.attempts;
      if (left <= 0) c.used = true;
      return fail(res, 400, 'ANSWER_MISMATCH', '答案不正确', { remainingAttempts: Math.max(0, left) });
    }

    c.used = true;
    challenges.delete(id);
    const t = issueToken();
    return send(res, 200, {
      ok: true,
      token: t,
      tokenType: 'Bearer',
      expiresIn: TOKEN_TTL_MS / 1000
    });
  }

  // 令牌自检：是否有效、还剩多久
  if (pathname === '/api/token/introspect' && req.method === 'GET') {
    const t = bearer(req);
    const rec = tokenRecord(t);
    if (!rec) return send(res, 200, { ok: true, active: false });
    return send(res, 200, {
      ok: true,
      active: true,
      expiresIn: Math.max(0, Math.round((rec.expiresAt - Date.now()) / 1000)),
      issuedAt: new Date(rec.createdAt).toISOString()
    });
  }

  // 主动注销：用户退出登录或令牌疑似泄露时调用
  if (pathname === '/api/token/revoke' && req.method === 'POST') {
    const t = bearer(req);
    const existed = tokens.delete(t);
    return send(res, 200, { ok: true, revoked: existed });
  }

  if (pathname === '/api/protected/data' && req.method === 'GET') {
    if (!tokenRecord(bearer(req))) {
      return fail(res, 401, 'UNAUTHORIZED', '缺少有效的访问令牌，请先完成验证码校验');
    }
    return send(res, 200, {
      ok: true,
      data: {
        message: '你已通过人机校验，这是受保护的网站数据。',
        serverTime: new Date().toISOString(),
        scopes: ['read:demo-data']
      }
    });
  }

  return fail(res, 404, 'NOT_FOUND', '接口不存在');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return fail(res, 405, 'METHOD_NOT_ALLOWED', '仅支持 GET');
  }
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== PUBLIC_DIR) {
    return fail(res, 403, 'FORBIDDEN', '非法路径');
  }
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      return fail(res, 404, 'NOT_FOUND', '页面不存在');
    }
    res.writeHead(200, Object.assign({
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store'
    }, SECURITY_HEADERS));
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;

  if (req.method === 'OPTIONS') {
    return send(res, 204, '');
  }
  if (pathname.startsWith('/api/')) {
    handleApi(req, res, pathname).catch(err => {
      fail(res, 500, 'INTERNAL_ERROR', err.message || '服务器内部错误');
    });
    return;
  }
  serveStatic(req, res, pathname);
});

// 过期数据定期清理，避免内存无限增长
const sweeper = setInterval(() => {
  const now = Date.now();
  for (const [id, c] of challenges) if (c.expiresAt < now || c.used) challenges.delete(id);
  for (const [t, rec] of tokens) if (rec.expiresAt < now) tokens.delete(t);
  for (const [ip, list] of rates) {
    const kept = list.filter(t => now - t < RATE_WINDOW_MS);
    if (kept.length) rates.set(ip, kept); else rates.delete(ip);
  }
}, 30 * 1000);
sweeper.unref();

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`captcha api server listening on http://${HOST}:${PORT}`);
  });
}

module.exports = { server, challenges, tokens, rates, sweeper };
