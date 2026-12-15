# 2026-12-15 Solare 改为手动签到提醒

## 用户指令

> 「脚本签到需要验证，你给我重新设置一下脚本，自动跳转账号我手动签，一个账号打开 safari，另一个打开我手机 Alook 浏览器我手动签到」

## 根因（2026-12-14 实测）

- Solare 领取奖励前新增 hCaptcha；`POST /api/billing/daily` 返回
  `Please complete a quick security check to continue.`
- 网页通过的验证码不传给 Egern 脚本；手动运行脚本 = 重新发一次请求，必然再被拦。
- 两号当天实际已领：主号 21→27 Sun、新号 16→22 Sun，连签均 4 天；
  v2 的红色「签到失败」是误报。
- 保留密码自动登录还会在站点留登录记录，对一个只靠签到攒 Sun 的账号没有收益。

## 本次改动

| 文件 | 变化 |
|---|---|
| `solare_manual_notice.js` | 新增。只读 `/api/session` + 发通知 + `action.openUrl` 到签到页，始终 `return true` |
| `solare-egern.yaml` | 新增 Solare 提醒配置，env 指定 Safari=`zhuceyong55`、Alook=`ayioyayo` |
| `SOLARE-MANUAL-CHECKIN.md` | 新增，写清原因、配置、手动步骤 |
| `solare_checkin.js` | **保留不动**（站点取消验证时可直接换回） |
| `_t.mjs` → `test_solare_notice.mjs` | 本地桩 5 场景全过 |

## 上线步骤（用户侧）

1. Egern → 配置 → 删除旧的「Solare 签到」schedule 项（`solare_checkin.js`）；
2. 导入 `solare-egern.yaml` 或按 YAML 手填新 schedule；
3. 手动运行一次，确认收到「Solare 手动签到」通知，点击能打开 `/store`。

## 未做

- 未改动站点、未修改 Sun 余额、未尝试绕过 hCaptcha。
- 未删除旧脚本与 VPS 上的 `solare_checkin.py`（保留回退）。
