/**
 * Solare 手动签到提醒 · Egern 定时脚本 v4
 * 站点：https://me.solare.cc
 *
 * 为什么是提醒而不是签到：
 *   Solare 领取每日奖励前加了 hCaptcha 真人校验，脚本直连
 *   POST /api/billing/daily 必定返回
 *   “Please complete a quick security check to continue.”
 *   网页通过的验证码不会传给脚本，所以自动签到只能改回手动。
 *
 * 本脚本只做提醒与跳转，不登录、不领取：
 *   1) 只读 GET /api/session（未登录也合法），拿当前浏览器里是哪个号、多少 Sun；
 *   2) 发一条通知，写明 Safari 开哪个号、Alook 开哪个号；
 *   3) action.openUrl 打开签到页。
 *
 * 跳转目标（可调）：
 *   SOLARE_NOTICE_URL 默认 https://me.solare.cc/store（系统浏览器 / Safari）。
 *   想改成唤起 Alook，可填 alook://https%3A%2F%2Fme.solare.cc%2Fstore，
 *   但能否被 Alook 正确接管取决于该 App 的 scheme 与 iOS 授权，
 *   未在设备上核实前建议保持默认。
 *
 * 用法（Profile.yaml → scriptings）：
 *   - schedule:
 *       name: "Solare 手动签到提醒"
 *       cron: "10 9,21 * * *"
 *       script_url: "https://raw.githubusercontent.com/ayioyiyo/egern-scripts/main/solare_manual_notice.js?v=20261215-2"
 *       timeout: 30
 *       env:
 *         SOLARE_SAFARI_ACCOUNT: "zhuceyong55"
 *         SOLARE_ALOOK_ACCOUNT: "ayioyayo"
 * 不需要密码，也不需要 MITM；solare.cc 仍然要 DIRECT（住宅 IP 才不被风控）。
 */

const VERSION = "v4";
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

/** 只读查看当前浏览器会话；失败不影响提醒 */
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

function session(ctx) {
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
  const target = envOf(ctx, "SOLARE_NOTICE_URL") || STORE_URL;
  const who = await peek(ctx);

  const lines = [
    "两个号各点 Claim 并过验证码：",
    "• Safari：" + safariAcc,
    "• Alook：" + alookAcc,
  ];
  if (who && who.username) {
    lines.push("当前浏览器：" + who.username + "（" + who.sun + " Sun）");
  }
  lines.push("脚本不再自动签到；点通知打开签到页。");

  notify(
    ctx,
    "Solare 手动签到 · " + session(ctx),
    lines.join("\n"),
    "hCaptcha 需真人验证，请手动领取",
    target
  );

  // 提醒任务没有“失败”这一说
  return true;
}
