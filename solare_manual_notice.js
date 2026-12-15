/**
 * Solare 手动签到提醒 · Egern 定时脚本 v3
 * 站点：https://me.solare.cc
 *
 * 背景：Solare 已在「领取每日奖励」时加 hCaptcha 真人校验，脚本里的接口签到
 * （POST /api/billing/daily）必定被拦，继续自动签到只会产生红色「签到失败」。
 *
 * 本脚本不再尝试领取任何 Sun，只做三件事：
 *   1) 用只读的 /api/session 看一眼当天是否已经领过（未登录也能跑，仅作提示）；
 *   2) 发一条提醒通知，点开即进入签到页；
 *   3) 输出两号该用哪个浏览器，方便你照着手动签。
 *
 * 建议的分工（用户名映射可在 env 里改）：
 *   - 主号 zhuceyong55  → Safari
 *   - 新号 ayioyayo     → Alook
 * 用一个浏览器前台开一个号、另一个浏览器开另一个号，两个号各自过验证码，互不顶掉登录。
 *
 * 用法（Profile.yaml → scriptings）：
 *   - schedule:
 *       name: "Solare 手动签到提醒"
 *       cron: "10 9,21 * * *"
 *       script_url: "https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/solare_manual_notice.js?v=20261215-1"
 *       timeout: 30
 *       env:
 *         SOLARE_SAFARI_ACCOUNT: "zhuceyong55"
 *         SOLARE_ALOOK_ACCOUNT: "ayioyayo"
 * 不需要 SOLARE_ACCOUNTS 密码，也不会向站点发送登录请求。
 *
 * 通知需 App 能弹；Egern 脚本每次运行只在有返回值时显示结果，
 * 所以这里始终返回 true，避免再把提醒显示成「失败」。
 */

const VERSION = "v3";
const STORE_URL = "https://me.solare.cc/store";
const SESSION_URL = "https://me.solare.cc/api/session";
const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function envOf(ctx, key) {
  try {
    const v = ctx && ctx.env ? ctx.env[key] : undefined;
    return v === undefined || v === null ? "" : String(v).trim();
  } catch (e) {
    return "";
  }
}

function notify(ctx, title, body, subtitle, actionUrl) {
  const opt = {
    title: title,
    subtitle: subtitle || "",
    body: body,
    sound: true,
    duration: 12,
  };
  if (actionUrl) opt.action = { type: "openUrl", url: actionUrl };
  try {
    if (ctx && typeof ctx.notify === "function") {
      ctx.notify(opt);
      return;
    }
    if (typeof $notification !== "undefined" && $notification.post) {
      $notification.post(title, subtitle || "", body);
      return;
    }
    if (typeof $notify !== "undefined") {
      $notify(title, subtitle || "", body);
      return;
    }
  } catch (e) {
    console.log("[notify failed] " + (e && e.message ? e.message : e));
  }
  console.log(title + " | " + body);
}

/** 只读看一眼游客/当前会话；失败不影响提醒。 */
async function peek(ctx) {
  try {
    if (!(ctx && ctx.http && typeof ctx.http.get === "function")) return null;
    const r = await ctx.http.get(SESSION_URL, {
      headers: { Accept: "application/json", "User-Agent": UA },
      timeout: 15000,
    });
    const text = await r.text();
    const j = text ? JSON.parse(text) : null;
    if (j && j.user) return { username: j.user.username, sun: j.user.sun };
  } catch (e) {}
  return null;
}

function clock(ctx) {
  try {
    const h = new Date().getHours();
    return h < 15 ? "上午场" : "晚间场";
  } catch (e) {
    return "";
  }
}

export default async function (ctx) {
  const safariAcc = envOf(ctx, "SOLARE_SAFARI_ACCOUNT") || "zhuceyong55";
  const alookAcc = envOf(ctx, "SOLARE_ALOOK_ACCOUNT") || "ayioyayo";
  const who = await peek(ctx);

  const lines = [
    "两个号都点 Claim 并过验证码：",
    "• Safari：" + safariAcc,
    "• Alook：" + alookAcc,
  ];
  if (who && who.username) {
    lines.push("当前浏览器：" + who.username + "（" + who.sun + " Sun）");
  }
  lines.push("脚本不再自动签到，点通知打开签到页。");

  notify(
    ctx,
    "Solare 手动签到 · " + clock(ctx),
    lines.join("\n"),
    "hCaptcha 需真人验证，请手动领取",
    STORE_URL
  );

  // 始终返回 true：提醒任务没有“失败”这回事
  return true;
}
