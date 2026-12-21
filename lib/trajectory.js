'use strict';

// 滑块轨迹反机器人分析：与前端演示同源，服务端独立复核，防止只伪造坐标。
function avg(a) {
  if (!a.length) return 0;
  return a.reduce((s, v) => s + v, 0) / a.length;
}

function sdOf(a) {
  if (a.length < 2) return 0;
  const m = avg(a);
  return Math.sqrt(avg(a.map(v => (v - m) * (v - m))));
}

// samples: [{x, y, t}]，t 为毫秒时间戳（可为相对时间）
function analyze(samples) {
  if (!Array.isArray(samples)) return { ok: false, score: 0, reason: '轨迹格式不正确' };
  const s = samples.filter(p => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.t)));
  const n = s.length;
  if (n < 4) return { ok: false, score: 12, reason: '采样点过少，疑似脚本直接置位' };

  let score = 100;
  const reasons = [];
  const dur = Number(s[n - 1].t) - Number(s[0].t);
  if (dur < 200) { score -= 45; reasons.push('拖动过快'); }

  const speeds = [];
  let pauses = 0, jump = false;
  for (let i = 1; i < n; i++) {
    const dt = Number(s[i].t) - Number(s[i - 1].t);
    const dx = Math.abs(Number(s[i].x) - Number(s[i - 1].x));
    if (dt > 70) pauses++;
    if (dt > 0 && dt < 16 && dx > 60) jump = true;
    speeds.push(dx / Math.max(dt, 1) * 1000);
  }

  const mean = avg(speeds);
  const cv = mean > 0 ? sdOf(speeds) / mean : 0;
  if (cv < 0.22) { score -= 38; reasons.push('速度过于匀速'); }
  else if (cv < 0.35) score -= 12;

  if (pauses === 0) score -= 8;
  if (sdOf(s.map(p => Number(p.y) || 0)) < 0.8) score -= 12;
  if (jump) { score -= 40; reasons.push('出现瞬间跳变'); }

  score = Math.max(0, Math.min(100, Math.round(score)));
  return { ok: true, score, cv: Number(cv.toFixed(3)), reason: reasons.join('、') };
}

// minScore <= 0 表示该难度不强制轨迹
function verify(samples, minScore) {
  if (minScore <= 0) return { pass: true, score: null, skipped: true };
  const r = analyze(samples);
  if (!r.ok) return { pass: false, score: r.score, reason: r.reason };
  return { pass: r.score >= minScore, score: r.score, cv: r.cv, reason: r.reason };
}

module.exports = { analyze, verify };
