# Jarvis 公益站每日签到 · Egern

两种登录方式，脚本按顺序自动选：

1. **账号密码直登（推荐，无需 MITM）**：Egern 定时任务用手机本机网络 POST `/api/v1/auth/login`。电脑端会被 Cloudflare 1010 拦，手机住宅出口通常不受影响。
2. **浏览器令牌回落**：密码直登被 Turnstile 拦下时，用你在 Safari 正常登录后由 Egern HTTP 响应脚本捕获的 refresh token 续期签到。

## 配置（最省事）

只加一个定时脚本即可，MITM 不是必需的：

```yaml
scriptings:
  - schedule:
      name: "Jarvis 每日签到"
      cron: "10 9 * * *"
      script_url: "https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/jarvis_checkin.js?v=20261214-2"
      timeout: 120
      env:
        JARVIS_EMAIL_1: "第一个账号邮箱"
        JARVIS_PASSWORD_1: "第一个账号密码"
        JARVIS_EMAIL_2: "第二个账号邮箱"
        JARVIS_PASSWORD_2: "第二个账号密码"
```

账号密码写在 Egern 本机任务 env 中，不要提交到 GitHub 或公开配置。完整配置见 [`jarvis-egern.yaml`](./jarvis-egern.yaml)。

## 可选兜底：浏览器令牌捕获

如果日志出现 `登录失败：turnstile verification failed`，再加下面这条 HTTP 响应脚本，并开启全局 MITM、`jarvisai.to` 直连、`http_captures` 包含 `jarvisai.to`，以及安装并信任 Egern CA 证书：

```yaml
  - http_response:
      name: "Jarvis 登录令牌捕获"
      match: "^https://jarvisai\\.to/api/v1/auth/"
      script_url: "https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/jarvis_checkin.js?v=20261214-2"
      body_required: true
      timeout: 15
```

**捕获与签到必须使用完全相同的 `script_url`。** 不同 `script_url` 的脚本可能看不到彼此的本地存储，这是之前只报 `NO_CAPTURED_SESSION` 的主要原因之一。

然后开着 Egern，在 Safari 打开 `https://jarvisai.to/custom/perks` 登录一次。成功后会有一次「Jarvis 登录态已保存」提示。令牌和密码都不会出现在通知或日志里。

## 脚本行为

- 先尝试密码登录；成功就立刻用返回的 refresh token 轮换出签到端独立令牌链。
- 密码登录被 Turnstile 拦（`turnstile` / `captcha` / `verification`）时，自动回落到本机已捕获的令牌。
- 每次轮换得到的 refresh token **先落库并回读校验**，再查询签到状态，避免令牌链断掉。
- 今天已签到就跳过；未签到才调用签到最后一次。
- 多账号独立存储、顺序执行，单号失败不影响其它号。
- 登录失败提示只发一次，避免重复登录时刷屏。
- 想换新提示：删除 Egern 脚本存储里的 `jarvis_capture_alert` 键。

## 排查

| 现象 | 含义 | 处理 |
|---|---|---|
| `turnstile verification failed` | 密码直登被要求人机验证 | 改用捕获兜底，或换手机网络重试 |
| `需要先过 Turnstile...` | 没密码、也没有捕获令牌 | 在 env 补 `JARVIS_PASSWORD_N`，或走捕获兜底 |
| `NO_CAPTURED_SESSION` | 捕获钩子没保存成功 | 核对 MITM/证书/`body_required` 以及两个条目 `script_url` 是否一致 |
| `ROTATED_TOKEN_NOT_PERSISTED` | 写库后回读不一致 | 检查 Egern 脚本存储是否可用 |

## 说明

你提供的 AgentRouter 脚本用账号密码直登、不依赖 MITM，这个思路被采纳为模式 A。但它是另一个站点的接口与字段，不能直接套用；Jarvis 的 Turnstile 也无法由脚本代替完成。

Jarvis 页面说明同一人只保留最早注册的账号，后注册账号可能停用。只配置符合站点规则的账号。

## 文件

- [`jarvis_checkin.js`](./jarvis_checkin.js) — 单文件双模式，同时用于定时签到和 HTTP 响应捕获
- [`jarvis-egern.yaml`](./jarvis-egern.yaml) — 完整配置示例
- [`jarvis_capture.js`](./jarvis_capture.js) — 旧版单独捕获脚本，已不再需要
