# Egern Scripts

Egern 定时脚本集合（ayioyiyo）。

---

## 星驰API公益站 自动签到（签到 v11 / 捕获 v12）

站点：https://api.xingchiapi.com ｜ 每日 +300 额度，0 点（UTC+8）刷新，**不补签**

### 捕获脚本 v12：首次通知一次，接管后自动停止

- 每个账号首次成功保存登录令牌时通知一次；浏览器自身刷新令牌时静默更新，不再连续弹提示。
- 定时签到脚本首次成功轮换 `refresh_token` 后，将该账号标记为签到端接管。之后忽略该账号的浏览器刷新响应，不再覆盖签到令牌链。
- 若签到令牌链需要恢复，重新在浏览器登录该账号即可重新捕获并通知一次。日常停止捕获不依赖那个手动开关。

### v10 修了什么（两个真 bug）

你遇到的这两个问题，根因是同一个 —— **v9 的令牌镜像机制**：

| 现象 | v9 的根因 | v10 的做法 |
|---|---|---|
| **一个号退出，另一个号也签不到** | v9 持续把浏览器的 `refresh_token` 抄进存储，签到方的令牌**就是**浏览器那份。浏览器一退出，服务端删掉的正是你唯一那份 RT，链直接断 | 每个账号使用独立令牌键。首次捕获后，定时脚本刷新一次取得独立 RT；之后浏览器退出、换号、清缓存都不影响签到 |
| **两个号余额显示成一样** | v9 写的是**全局键** `xingchi_auth:captured`，每抓一次就覆盖成"最后一个账号"；解不出邮箱时还会写进"上次那个账号"的键 → A 号拿着 B 号的令牌，显示 B 的余额 | 每账号独立键 `xingchi_auth:<email>`；签到脚本用 JWT 邮箱做归属校验，邮箱不符或无法验证时丢弃，绝不跨账号使用 |

### 核心机制：账号独立链

```
浏览器登录 A ──/auth/login 响应──► 保存 A 的 access/refresh token
                                    首次通知一次；接管前的浏览器轮换静默更新
定时签到首次 refresh ────────────► 保存签到端专属的 RT_A'
                                    标记 A 已接管，忽略之后的浏览器 refresh

A 的签到链独立运行；重新手动登录 A 时才重新捕获一次
```

### 部署（一次性，3 分钟）

#### 1. 装 CA + 开 MITM

- Egern → 工具 → 证书 → 生成新证书 → 安装并信任（设置 → 通用 → 关于 → 证书信任设置）
- Egern → 全部连接 → 右上角 `...` → 开启 **全局 MITM**

#### 2. 添加「HTTP 响应脚本」

Egern → 工具 → 脚本 → `+` → **HTTP 响应脚本**

| 项 | 值 |
|---|---|
| 名称 | `星驰Token接管` |
| 匹配 | `^https://(api\.)?xingchiapi\.com/api/v1/auth/` |
| 脚本 URL | `https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/xingchi_capture.js?v=12` |
| 需要响应体 | **必须开启** |
| 超时 | 20 |

> 也可以直接用模块：`https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/xingchi-egern.yaml`

#### 3. 添加「定时脚本」

| 项 | 值 |
|---|---|
| 名称 | `星驰API签到` |
| Cron | `5 8 * * *` |
| 脚本 URL | `https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/xingchi_checkin.js` |
| 超时 | 60 |
| 环境变量 | **不用填**，纯靠接管 |

#### 4. ⭐ 逐个登录一次（双账号的关键）

**同一个浏览器同一时间只能登录一个号**（`localStorage` 按域名共享，后登录会覆盖前一个）。
所以请按这个顺序操作，**每个号各做一次**：

```
① 打开 https://api.xingchiapi.com ，登录【账号 A】（手动完成需要的人机验证）
② 收到一次「星驰Token已抓取 v12」通知 = A 的浏览器令牌已保存
③ 登录【账号 B】，等待 B 首次捕获通知
④ 长按定时脚本 → 立即运行，让签到脚本为 A、B 各自轮换出专属令牌链
⑤ 首次轮换成功后，浏览器刷新令牌不再触发提示或覆盖签到端令牌
```

> 已接管账号的浏览器后台刷新会被忽略。只有你重新手动登录该账号时才会重新捕获，并且只提示一次。

### 验证

长按定时脚本 → **立即运行**，通知里每个账号会各自显示**自己的**余额：

```
a@x.com：今日已签到（今日 +300，累计 2 天 / 600），余额 $6.00
b@x.com：签到成功 +300（累计 1 天 / 300），余额 $13.00
```

**两个余额不一样**才说明账号隔离生效了。

### 升级到 v10 后务必清一次旧数据

v9 留下的污染数据会被 v10 自动丢弃（归属校验），但为了干净，建议先清掉：

Egern → 工具 → 脚本 → 找到脚本 → **清空脚本存储**（或删除下列键）：

- `xingchi_auth:captured`（v9 的全局键，污染源）
- `xingchi_capture_done`（v9 的全局停机标记）
- 任何 `xingchi_auth:<邮箱>` 里**邮箱与键名不符**的条目

清完按上面第 4 步重新登录每个账号一次即可。

### 常见问题

**Q：升级后某个号还是签不到？**
看通知里的原因：
- 「存储中的令牌属于其他账号，已丢弃」→ 正常，v10 在清理 v9 污染。登录该号一次即可
- 「本地 refresh_token 已失效」→ 该号需要重新登录一次
- 「接管验证失败」→ 网络问题，重新登录一次

**Q：为什么不能两个号同时保持登录？**
站点前端把登录态放在 `localStorage`（按域名共享），一个域名只能存一份。这是站点设计，脚本无法改变。但**接管之后就不需要保持登录了**，这正是接管机制的价值。

**Q：多久需要重新登录一次？**
正常情况下**永远不用**。服务端 RT 没有固定有效期（靠每次轮换续命），脚本每天签到都会自动轮换。只有当你在浏览器里主动「退出登录」并且该号**尚未接管**时，才需要重新登录。

**Q：想彻底重置某个号？**
删掉 `xingchi_auth:<该号邮箱>` 和 `xingchi_capture_done:<该号邮箱>` 两个键，重新登录该号一次。

### 手动指定账号（不靠抓取，备用）

```json
XINGCHI_ACCOUNTS = [{"name":"主号","email":"a@x.com","refresh_token":"rt_xxx"}]
```

注意：`refresh_token` 必须真的是该 `email` 的，否则会被 v10 的归属校验丢弃（这是有意的保护）。

## Jarvis 公益站签到（Turnstile 浏览器令牌模式）

Jarvis 登录需要 Turnstile，签到任务不做验证码自动化。Egern 通过 `jarvis_capture.js` 捕获手机浏览器正常登录后的令牌，`jarvis_checkin.js` 再用 refresh token 续期并签到。首次捕获每个账号通知一次；签到端接管令牌链后忽略浏览器刷新，避免重复提示。部署和证书步骤见 [`JARVIS-CHECKIN.md`](./JARVIS-CHECKIN.md)，整套 Egern 配置见 [`jarvis-egern.yaml`](./jarvis-egern.yaml)。

---

## 文件说明

| 文件 | 类型 | 作用 |
|---|---|---|
| `xingchi_capture.js` | http_response | 登录时保存令牌；接管前静默更新，接管后停止处理浏览器刷新，每账号首次/重新登录提示一次 |
| `xingchi_checkin.js` | schedule | 每天读取各账号独立令牌签到，带归属校验 |
| `xingchi-egern.yaml` | 模块 | 星驰捕获和定时签到配置 |
| `jarvis_capture.js` | http_response | 捕获 Jarvis 浏览器登录及续期令牌；接管后忽略浏览器刷新 |
| `jarvis_checkin.js` | schedule | 用本机 refresh-token 链查状态并签到，不尝试处理 Turnstile |
| `jarvis-egern.yaml` | 模块 | Jarvis MITM 捕获和定时签到配置 |
| `JARVIS-CHECKIN.md` | 文档 | Jarvis 证书、浏览器登录及计划任务设置 |
