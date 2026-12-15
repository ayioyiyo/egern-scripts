# Solare 手动签到提醒（v3）

## 为什么改

2026-12-14 起，Solare 在「领取每日奖励」时会要求 hCaptcha 真人验证。
脚本直接调 `POST /api/billing/daily` 100% 被拦，报：

```
Please complete a quick security check to continue.
```

浏览器里通过的验证码**不会传给脚本**，所以脚本再怎么重试、手动运行都没用。
旧 v2 每天会产生两条红色「签到失败」，而当天实际已领，容易误判成漏签。

## 现在的做法（半自动）

脚本 `solare_manual_notice.js` **不再登录、不再领取**，只：

1. 只读请求 `GET /api/session`（不登录也允许），若当前浏览器已登录，带出用户名和余额；
2. 发一条通知：**Safari 开哪个号、Alook 开哪个号**；
3. 点通知直接打开 `https://me.solare.cc/store` 签到页；
4. 始终返回 `true`，不会再出现「失败」。

## 手动签到步骤（每个号 1 分钟）

1. **Safari** 打开 `https://me.solare.cc/store`，确认顶部是 `zhuceyong55`；
2. 点「Claim」，完成 hCaptcha，等余额 +X；
3. 切 **Alook** 打开同一地址，确认顶部是 `ayioyayo`（两个浏览器登录态互不影响）；
4. 点「Claim」，完成 hCaptcha。

> 两个号分开浏览器，是因为同域 cookie 会互相顶掉；Safari / Alook 各存一份，切号不用重新登录。

## 配置

```yaml
scriptings:
  - schedule:
      name: "Solare 手动签到提醒"
      cron: "10 9,21 * * *"
      script_url: "https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/solare_manual_notice.js?v=20261215-1"
      timeout: 30
      env:
        SOLARE_SAFARI_ACCOUNT: "zhuceyong55"
        SOLARE_ALOOK_ACCOUNT: "ayioyayo"
```

- 只提醒，不需要 `SOLARE_ACCOUNTS` 密码，也不需要 MITM 证书。
- `solare.cc` 仍需 `DIRECT` 规则（住宅 IP 才不被风控）。
- 时间段：北京 09:10 / 21:10；20 小时冷却下，其中一次一定在可领窗口内。

## 验证

`_t.mjs`（本地桩）5 个场景全过：

1. 正常双号映射 + 余额 + `action.openUrl`；
2. 未配 env 用默认映射；
3. 网络失败仍发提醒；
4. 通知权限异常不崩；
5. 无 http 客户端仍能提醒。

## 备注

- 若以后 Solare 取消验证，只要把旧的 `solare_checkin.js` 重新挂回即可（文件保留）。
- 这只改变提醒方式，不改变 Sun 余额；当天是否已领，以页面冷却倒计时为准。
