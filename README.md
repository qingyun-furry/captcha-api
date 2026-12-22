# 验证码服务

[![test](https://github.com/qingyun-furry/captcha-api/actions/workflows/test.yml/badge.svg)](https://github.com/qingyun-furry/captcha-api/actions/workflows/test.yml)

零依赖的 Node.js 验证码服务，自带演示页、前端组件和 API 文档。服务端出题、服务端判题，答案不会下发到前端。

支持三种题型：

- **字符**：服务端逐像素渲染的 PNG 位图，带正弦扭曲、噪点、干扰曲线
- **滑块拼图**：背景图 + 拼图块，校验横坐标，同时复核拖动轨迹
- **点选文字**：按类别点选指定数量的汉字

每种题型都有三档难度：`easy` / `hard` / `hell`。

## 在线体验

不用本地跑，直接打开：

- **交互演示**：https://yzm12.traesite.cn —— 三种题型、三档难度，可实时看轨迹评分和失败锁定
- **接口文档**：https://yzm12.traesite.cn/docs.html —— 完整字段说明 + 在线调试面板，可直接调接口
- **组件文件**：https://yzm12.traesite.cn/captcha-widget.js

线上实例是公开的演示服务，数据存在进程内存，重启即清空，请勿直接当生产环境使用。

## 特性

- 题目全部是服务端渲染的 PNG 位图，响应里没有可解析的文字或坐标标记
- 滑块轨迹风控：识别匀速、瞬移、无纵向抖动等机械特征
- 挑战一次性、限时、限次，超时和错满自动失效
- 令牌签发、自检、主动注销
- 单 IP 滑动窗口限流，静态与 API 响应统一安全头
- 无任何第三方依赖，只用 Node.js 20 内置模块

## 目录结构

```
server.js               HTTP 服务，同时托管静态页与 API
lib/captcha.js          题目生成与答案校验
lib/bitmap.js           零依赖 PNG 编码与光栅化
lib/font5x7.js          5x7 点阵字库
lib/trajectory.js       滑块轨迹分析
public/index.html       验证码交互演示
public/captcha-demo.js  演示页逻辑
public/captcha-widget.js 可直接引入的验证码组件
public/docs.html        API 参考手册 + 在线调试
public/docs.js          文档页逻辑
test/api.test.js        接口测试
```

## 本地运行

需要 Node.js 20，不需要 `npm install`。

```bash
node server.js
```

默认监听 `0.0.0.0:8000`，可以用 `PORT` 环境变量改端口：

```bash
PORT=3000 node server.js
```

打开 http://localhost:8000 是交互演示，http://localhost:8000/docs.html 是接口文档和在线调试。

## 测试

```bash
npm test
```

覆盖三种题型的成功与失败路径、滑块轨迹风控、令牌注销、限流等 10 项用例。

## 接口

Base URL 即服务地址，所有接口在 `/api` 下，跨域已开放。

### POST /api/captcha/challenge

申请一道新题。

请求体：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `type` | string | 否 | `char` / `slider` / `click`，默认 `char` |
| `level` | string | 否 | `easy` / `hard` / `hell`，默认 `hard` |

响应（200）：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `ok` | boolean | 固定 `true` |
| `challengeId` | string | 32 位十六进制，校验时回传 |
| `type` / `level` | string | 回显实际生效的题型与难度 |
| `expiresIn` | number | 秒，固定 `120` |
| `maxAttempts` | number | 固定 `3` |
| `image` | string | char / slider 都有，`data:image/png;base64,…` |
| `width` / `height` | number | 题目画布尺寸 |
| `length` | number | 仅 char，字符个数 |
| `pieceImage` | string | 仅 slider，拼图块 PNG（带透明通道） |
| `pieceY` | number | 仅 slider，拼图块顶部纵坐标 |
| `maxX` | number | 仅 slider，拼图块左边缘可拖动上限 |
| `pieceWidth` | number | 仅 slider，拼图块宽度（含凸包） |
| `trajectoryRequired` | boolean | 仅 slider，hard / hell 为 `true` |
| `items` | array | 仅 click，每项 `{ch, x, y, rot, size}` |
| `prompt` | object | 仅 click，`{label: '动物', count: 3}` |

### POST /api/captcha/verify

提交答案。成功即消耗该挑战并签发令牌。

请求体：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `challengeId` | string | 是 | 上一步返回的 ID |
| `answer` | string / object / array | 是 | 按题型不同，见下方示例 |

三种题型的 `answer`：

```jsonc
// 字符：字符串，不区分大小写
{ "challengeId": "…", "answer": "8WVQ2K" }

// 滑块：x 为拼图左边缘横坐标，trajectory 为拖动采样
{ "challengeId": "…", "answer": {
    "x": 173,
    "trajectory": [{ "x": 0, "y": 412, "t": 0 }, { "x": 36, "y": 415, "t": 90 }]
} }

// 点选：汉字数组，顺序无关
{ "challengeId": "…", "answer": ["猫", "狗", "鸟"] }
```

响应（200）：

```json
{ "ok": true, "token": "9c1f…", "tokenType": "Bearer", "expiresIn": 600 }
```

### GET /api/token/introspect

检查令牌是否仍有效，通过 `Authorization: Bearer <token>` 传入。

```json
// 有效
{ "ok": true, "active": true, "expiresIn": 542, "issuedAt": "2026-12-21T08:31:02.114Z" }

// 无效
{ "ok": true, "active": false }
```

### POST /api/token/revoke

主动让令牌失效，立即生效。

```json
{ "ok": true, "revoked": true }
```

### GET /api/protected/data

示例受保护接口，用来验证令牌链路。接自己的业务时，把这段鉴权逻辑搬过去。

```bash
curl -H "Authorization: Bearer <token>" http://localhost:8000/api/protected/data
```

### GET /api/health

健康检查，返回 `{ ok: true, time }`。

## 错误码

所有失败响应形如 `{ ok: false, error, message }`。

| HTTP | error | 含义 | 附加字段 |
| --- | --- | --- | --- |
| 400 | `ANSWER_MISMATCH` | 答案不正确 | `remainingAttempts` |
| 400 | `TRAJECTORY_REQUIRED` | 滑块没带轨迹 | — |
| 400 | `TRAJECTORY_SUSPICIOUS` | 轨迹像脚本 | `trajectoryScore`、`remainingAttempts` |
| 400 | `UNKNOWN_TYPE` | `type` 不在 char/slider/click 内 | — |
| 400 | `INVALID_JSON` | 请求体不是合法 JSON 或超过 32KB | — |
| 401 | `UNAUTHORIZED` | 令牌缺失、过期或伪造 | — |
| 410 | `CHALLENGE_GONE` | 挑战不存在或已使用 | — |
| 410 | `CHALLENGE_EXPIRED` | 超过 2 分钟 | — |
| 429 | `CHALLENGE_LOCKED` | 单题已错满 3 次 | — |
| 429 | `RATE_LIMITED` | 单 IP 超过 60 次/分钟 | — |

## 时限与限流

| 项目 | 值 |
| --- | --- |
| 挑战有效期 | 120 秒，一次性 |
| 单题容错 | 3 次（轨迹异常也计入） |
| 令牌有效期 | 600 秒，可提前注销 |
| 单 IP 限流 | 60 次 / 60 秒，滑动窗口，覆盖所有 `/api/*` |
| 请求体上限 | 32 KB |
| 过期清理 | 每 30 秒扫描一次 |

## 前端接入

### 方式一：引入组件

零依赖，约 12KB，一个 script 标签加一个空 div 就能跑完整个流程。

```html
<div data-captcha data-type="slider" data-level="hard"></div>
<script src="http://localhost:8000/captcha-widget.js"></script>
```

也可以手动挂载，配置更清楚：

```html
<div id="cap"></div>
<script src="http://localhost:8000/captcha-widget.js"></script>
<script>
  CaptchaWidget.mount('#cap', {
    type: 'char',
    level: 'hard',
    apiBase: 'http://localhost:8000',
    onSuccess: function (token) {
      // token 交给后端，或放进业务请求头
      console.log(token);
    },
    onError: function (err) {
      console.warn(err.code, err.message);
    }
  });
</script>
```

组件选项：

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `type` | string | `'char'` | 题型 |
| `level` | string | `'hard'` | 难度 |
| `apiBase` | string | 脚本同源 | 验证码服务地址 |
| `onSuccess` | function | — | `(token, res)` 校验通过时触发 |
| `onError` | function | — | `(err)` 失败时触发，`err.code` 为错误码 |

实例方法：`reset()` 重新取题，`getToken()` 取当前令牌。

### 方式二：自己调接口

适合要完全自定义 UI 的场景。完整代码在 [docs.html](public/docs.html) 的「方式二：手写 JS 接入」一节，覆盖三种题型的渲染与轨迹采集。

## 部署

### 直接跑在服务器上

```bash
PORT=8000 node server.js
```

用 systemd 或 pm2 守护即可，无依赖，不需要构建步骤。

### Docker

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY . .
ENV PORT=8000
EXPOSE 8000
CMD ["node", "server.js"]
```

### 函数计算 / 容器平台

要求：

- 单进程前台运行，监听 `0.0.0.0`，端口取自 `PORT` 环境变量
- 启动失败时以非零状态码退出
- 打包时不需要 `node_modules`，远程不需要安装依赖

本项目已在函数计算类平台上部署验证过，构建脚本只需把 `server.js`、`lib/`、`public/` 复制到输出目录，启动脚本执行 `node server.js`。

### 反向代理

放在 Nginx 后面时，需要透传真实 IP，否则限流会按代理 IP 计算：

```nginx
location / {
    proxy_pass http://127.0.0.1:8000;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header Host $host;
}
```

服务端从 `X-Forwarded-For` 的第一个地址取客户端 IP。

## 接入到自己的业务

验证码令牌只证明「刚才有人通过了人机校验」，不代表用户身份。推荐流程：

1. 前端拿到 token，随登录请求一起提交
2. 后端调 `/api/token/introspect` 校验
3. 校验通过后签发你自己的 session，并顺手 `revoke` 这个令牌，避免被重复使用

```js
app.post('/api/login', async (req, res) => {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  const r = await fetch(API + '/api/token/introspect', {
    headers: { Authorization: 'Bearer ' + t }
  }).then(x => x.json());

  if (!r.active) return res.status(403).json({ error: 'CAPTCHA_REQUIRED' });

  // 通过后才继续验证账号密码、签发 session
  await fetch(API + '/api/token/revoke', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + t }
  });
  res.json({ ok: true });
});
```

## 已知限制

- **状态存在进程内存。** 挑战、令牌、限流计数都是内存 Map，单实例可用，重启即清空。多实例或 serverless 环境需要换成 Redis 等共享存储。
- **轨迹风控只能提高门槛。** 能识别机械特征，但真人用自动化工具也能伪造，建议与限流、业务风控一起用。
- **点选题下发的是渲染坐标。** 目标汉字本身不下发，但 `items` 里含所有候选字，靠「找对类别」区分人机。
- **跨域默认全开放。** 生产环境建议在网关层限制 `Origin` 白名单。

## License

见 [LICENSE](LICENSE)。
