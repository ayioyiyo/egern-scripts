# 2026-12-14 · Jarvis 签到改双模式（密码直登优先）

## 原因

用户在 Egern 真机登录 Jarvis 后仍报 `NO_CAPTURED_SESSION`（两个账号都失败），指出脚本有问题。用户同时提供了第三方脚本 `ddgksf2013/Scripts/agentrouter_checkin.js`，要求参考。

## 根因

1. 原设计只有「浏览器响应捕获 → 定时脚本读取」一条路，捕获一旦失败就完全没有可用登录态，且旧脚本把捕获异常全部静默吞掉，只留下 `NO_CAPTURED_SESSION`，无法判断是钩子没触发、没拿到令牌还是存储失败。
2. 捕获与签到是两个不同的 `script_url`（`jarvis_capture.js` / `jarvis_checkin.js`）。Egern 官方文档未定义跨脚本 `ctx.storage` 是否共享，这本身就是不确定依赖。
3. 参考脚本的思路是**用手机本机网络账号密码直登**，不依赖 MITM。这正好绕开捕获链的不确定性。

## 改动

- `jarvis_checkin.js` 合并为单文件双模式，`http_response` 与 `schedule` 共用同一 `script_url`：
  - 模式 A：`POST /api/v1/auth/login` 用 `JARVIS_EMAIL_N` / `JARVIS_PASSWORD_N` 直登（手机网络，无需 MITM）。
  - 模式 B：密码登录被 Turnstile 拦（识别 `turnstile|captcha|verification`）时，回落到浏览器捕获的 refresh token。
- 轮换得到的 refresh token **先落库并回读校验**，再查询签到状态；校验失败抛 `ROTATED_TOKEN_NOT_PERSISTED`。
- 捕获钩子失败改为有提示（每账号只提示一次，避免刷屏）；成功时明确告知已写入本机存储。
- 更新 `jarvis-egern.yaml`：密码变量默认填好占位，捕获条目标注为可选兜底，`script_url` 统一为 `jarvis_checkin.js?v=20261214-2`。
- 重写 `JARVIS-CHECKIN.md`：以「只加一个定时脚本」为主路径，MITM 捕获降级为可选兜底，并补排查表。

## 验证

`node --check` 通过；本地按 Egern 语义（同一模块供响应脚本与定时脚本调用、共享存储、限制响应体只能消费一次）跑了 5 个场景，全部符合预期：

1. 密码登录 → 刷新 → 今日已签到（`来源 password`）
2. 密码被 Turnstile 拦 → 回落捕获令牌 → 签到成功（`来源 capture`）
3. 既无密码也无捕获 → 明确提示补密码或登录一次
4. 浏览器登录响应被保存；接管后浏览器 refresh 被忽略
5. 连续 3 次登录失败只提示 1 次

未在 Egern 真机运行；手机网络下密码登录能否绕过 Turnstile 需用户实测确认。
