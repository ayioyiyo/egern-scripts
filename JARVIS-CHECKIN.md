# Jarvis 公益站每日签到 · Egern

在 iPhone 的 Egern 中定时登录 Jarvis 公益站，检查当天签到状态；未签到时领取每日额度。

## 配置

1. 在 Egern 添加定时脚本，Raw URL 为：
   `https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/jarvis_checkin.js`。
2. 在**这个计划任务**的 `env` 设置中配置账号。只配置全局环境变量或脚本存储变量不会传给计划任务。配置示例：

   ```yaml
   scriptings:
     - schedule:
         name: "Jarvis 签到"
         cron: "10 9 * * *"
         script_url: "https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/jarvis_checkin.js"
         timeout: 120
         env:
           JARVIS_EMAIL_1: "邮箱1"
           JARVIS_PASSWORD_1: "密码1"
           JARVIS_EMAIL_2: "邮箱2"
           JARVIS_PASSWORD_2: "密码2"
   ```

   单账号只设置 `_1` 两项。每个账号使用独立变量，避免密码中的逗号或冒号被当作分隔符。旧格式 `JARVIS_ACCOUNTS: "邮箱1:密码1,邮箱2:密码2"` 仍兼容。环境变量放在 `schedule` 项目下，不要写到 GitHub 文件或公开配置中。
3. 添加直连规则：`DOMAIN-SUFFIX,jarvisai.to,DIRECT`，并确保它排在代理规则之前。
4. 保存后手动运行一次；正常时会显示今日已签到或签到结果。确认后保留每天 09:10 的计划。

## 行为

- 使用邮箱和密码调用站点登录 API。
- 先读取 perks 状态；当天已签到则跳过。
- 仅在当天尚未签到时调用领取接口。
- 顺序处理多个账号；单个账号失败不会阻止后续账号。
- 运行日志显示账号序号、签到状态或简短错误说明；密码、访问令牌会屏蔽，邮箱也会从错误文本中移除。

> Jarvis 页面说明：同一人只保留最早注册的账号，后注册账号可能停用。请仅添加符合站点规则的账号。

脚本文件：[`jarvis_checkin.js`](./jarvis_checkin.js)
