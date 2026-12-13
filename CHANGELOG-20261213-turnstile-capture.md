# 2026-12-13 · Jarvis Turnstile 令牌捕获与星驰静默接管

## 原因

用户实测 Jarvis Egern 登录返回 `HTTP_400_CODE_400_turnstile verification failed`，并指出星驰捕获脚本的开关不可靠、令牌轮换时反复弹提示，要求“抓取成功后是不是可以不用抓了”。

## 改动

- 新增 `jarvis_capture.js`：仅从 Jarvis 的真实浏览器 login/refresh 响应捕获令牌，按 JWT 邮箱隔离保存到 Egern 本地脚本存储；捕获成功仅通知一次。
- 重写 `jarvis_checkin.js`：不再用密码直登；刷新 RT 后先保存轮换结果，再查状态和签到。定时端接管后标记 `managed_by_checkin`，捕获器忽略该账号后续浏览器刷新；手动重新登录时可重新捕获。
- 新增 `jarvis-egern.yaml` 与更新 `JARVIS-CHECKIN.md`：限定 MITM/响应捕获到 `jarvisai.to`，任务变量只需要账号邮箱，不要求保存密码。
- 更新 `xingchi_capture.js` 至 v12：首次捕获/明确重新登录时通知；接管前 RT 变化静默更新；`seed_from_browser=false` 后忽略该账号后续浏览器流量，避免重复提示和覆盖签到端令牌。保留 `XINGCHI_CAPTURE` 作为人工暂停开关，并将显式 on/off 值镜像到本地存储，供未提供 `ctx.env` 的脚本上下文继续沿用。
- 更新 `xingchi-egern.yaml` 捕获脚本 URL 版本参数，减少旧脚本缓存。

## 验证

验证记录写入 `verification-log.md`。本轮未在 Egern 真机上运行响应捕获或定时任务；首次真实登录和签到仍需用户在手机上完成一次验收。
