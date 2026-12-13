# Jarvis 公益站每日签到 · Egern

Jarvis 登录现在要求 Turnstile。Egern 脚本不尝试处理验证码：你在手机浏览器正常登录并通过验证，Egern 只捕获本站登录/续期响应中的令牌；签到任务用 refresh token 续期并领取额度。

## 一次性配置

1. 将本仓库的 `jarvis-egern.yaml` 合并到 Egern 配置。它包含针对 `jarvisai.to` 的 MITM/HTTP response 捕获和每日计划任务。
2. 在 Egern 启用 HTTPS MITM，并安装、信任 Egern 证书。如果证书已为其他捕获脚本配置，只需确认 MITM 范围也包括 `jarvisai.to`。
3. 在计划任务的 `env` 中填邮箱（不用填写密码）：

   ```yaml
   env:
     JARVIS_EMAIL_1: "第一个账号邮箱"
     JARVIS_EMAIL_2: "第二个账号邮箱"
   ```

   单账号只留 `_1`。变量必须放在这个 `schedule` 项下。
4. 添加直连规则：`DOMAIN-SUFFIX,jarvisai.to,DIRECT`。Egern 需要保持运行并启用配置。
5. 在 Egern 已启用的情况下，用 iPhone Safari 打开 `https://jarvisai.to/custom/perks`，逐个账号正常登录并完成 Turnstile。每个账号首次捕获成功会提示一次，令牌不会显示在通知或日志里。
6. 手动运行「Jarvis 每日签到」。首次成功刷新后，签到任务会接管新的 refresh-token 链；浏览器后续令牌更新静默处理，接管后不再捕获该账号的浏览器刷新。以后如果会话失效，重新在 Safari 登录即可重新捕获。

## 计划任务

`jarvis-egern.yaml` 默认每天 09:10 运行，超时 120 秒。Raw 脚本分别是：

- 捕获：`https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/jarvis_capture.js`
- 签到：`https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/jarvis_checkin.js`

## 行为与隐私

- 每个账号独立存储在 Egern 本机脚本存储。
- 每次签到先轮换 refresh token 并立刻落库，再查询当天状态；已签到就跳过，未签到才领取。
- 捕获脚本仅处理 Jarvis `/api/v1/auth/login` 与 `/auth/refresh` 响应。首次捕获每账号通知一次；轮换时静默更新。签到端接管后忽略浏览器刷新，手动重新登录仍可重新捕获。
- 账号密码不需要放进 Egern 任务变量，也不应放进 GitHub；任务变量只填邮箱。
- Jarvis 说明同一人只保留最早注册的账号，后注册账号可能停用。请只配置符合站点规则的账号。

## 单独脚本

- [`jarvis_capture.js`](./jarvis_capture.js)
- [`jarvis_checkin.js`](./jarvis_checkin.js)
- [`jarvis-egern.yaml`](./jarvis-egern.yaml)
