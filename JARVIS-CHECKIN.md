# Jarvis 公益站每日签到 · Egern

在 iPhone 的 Egern 中定时登录 Jarvis 公益站，检查当天签到状态；未签到时领取每日额度。

## 配置

1. 在 Egern 添加定时脚本，脚本 URL 使用本仓库 Raw 文件链接：
   `https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/jarvis_checkin.js`
2. 在计划任务里配置环境变量 `JARVIS_ACCOUNTS`，格式为 `邮箱:密码`；多账号用英文逗号分隔：
   `email1:password1,email2:password2`
3. 建议设为每天 09:10 运行，并添加直连规则：`DOMAIN-SUFFIX,jarvisai.to,DIRECT`。
4. 先手动运行一次，确认 Egern 通知显示正常，再启用定时。

凭据必须保存在 Egern 的本地计划任务环境变量中。不要写进 YAML、脚本、GitHub 文件或公开订阅链接。

## 行为

- 使用邮箱和密码调用站点登录 API。
- 先读取 perks 状态；当天已签到则跳过。
- 仅在当天尚未签到时调用领取接口。
- 顺序处理多个账号；单个账号失败不会阻止后续账号。
- 通知只显示账号序号、连续天数和短错误码，不输出邮箱、密码、访问令牌或完整服务端响应。

> Jarvis 页面说明：同一人只保留最早注册的账号，后注册账号可能停用。请仅添加符合站点规则的账号。

脚本文件：[`jarvis_checkin.js`](./jarvis_checkin.js)
