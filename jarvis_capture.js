// Jarvis login token capture for Egern HTTPS response scripts.
// Captures only successful /api/v1/auth/login and /auth/refresh responses.
// Tokens are stored in Egern local script storage, never logged or uploaded.

const PREFIX = "jarvis_auth:";
const BASE_HOST = "jarvisai.to";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function decodeBase64Url(value) {
  const input = String(value || "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  let buffer = 0, bits = 0, bytes = [];
  for (let i = 0; i < input.length; i++) {
    const v = B64.indexOf(input.charAt(i));
    if (v < 0) continue;
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) { bits -= 8; bytes.push((buffer >> bits) & 255); }
  }
  let out = "";
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i++];
    if (b < 128) out += String.fromCharCode(b);
    else if (b < 224 && i < bytes.length) out += String.fromCharCode(((b & 31) << 6) | (bytes[i++] & 63));
    else if (b < 240 && i + 1 < bytes.length) out += String.fromCharCode(((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63));
    else if (i + 2 < bytes.length) {
      let cp = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
    }
  }
  return out;
}

function emailFromJwt(token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length < 2) return "";
    const payload = JSON.parse(decodeBase64Url(parts[1]));
    return String(payload.email || "").toLowerCase().trim();
  } catch (_) { return ""; }
}

function unwrap(json) {
  return json && json.data && typeof json.data === "object" ? json.data : json;
}

function notify(ctx, title, body) {
  try {
    if (ctx && typeof ctx.notify === "function") ctx.notify({ title, body, sound: false });
    else console.log(title + ": " + body);
  } catch (_) { console.log(title + ": " + body); }
}

export default async function (ctx) {
  const url = String((ctx && ctx.request && ctx.request.url) || "");
  if (!url.startsWith("https://" + BASE_HOST + "/api/v1/auth/login") &&
      !url.startsWith("https://" + BASE_HOST + "/api/v1/auth/refresh")) return;
  if (!ctx || !ctx.response || typeof ctx.response.text !== "function") return;

  let body = "";
  try { body = await ctx.response.text(); } catch (_) {}
  try {
    const data = unwrap(JSON.parse(body || "{}")) || {};
    const access = String(data.access_token || "");
    const refresh = String(data.refresh_token || "");
    const email = emailFromJwt(access) || String((data.user && data.user.email) || "").toLowerCase().trim();
    if ((data.code !== undefined && data.code !== 0) || !email || (!access && !refresh)) {
      return { body };
    }

    let prior = {};
    try {
      const saved = ctx.storage && ctx.storage.get(PREFIX + email);
      if (saved) prior = JSON.parse(String(saved)) || {};
    } catch (_) {}

    const isLogin = url.indexOf("/api/v1/auth/login") >= 0;
    // After the scheduled script has rotated the browser seed into its own
    // refresh-token chain, ignore browser refreshes. A new interactive login
    // is still accepted and starts a fresh seed for this account.
    if (!isLogin && prior.managed_by_checkin === true) return { body };

    const hadSeed = !!prior.refresh_token;
    const state = {
      email,
      access_token: access || String(prior.access_token || ""),
      refresh_token: refresh || String(prior.refresh_token || ""),
      updated_at: Math.floor(Date.now() / 1000),
      managed_by_checkin: false
    };
    try {
      const payload = JSON.parse(decodeBase64Url(state.access_token.split(".")[1]));
      state.expires_at = Number(payload.exp || 0);
    } catch (_) { state.expires_at = Number(prior.expires_at || 0); }
    if (ctx.storage && typeof ctx.storage.set === "function") {
      ctx.storage.set(PREFIX + email, JSON.stringify(state));
      // First capture (or a fresh manual login after takeover) gets one notice.
      // Token rotations while the browser session is active update silently.
      if (state.refresh_token && (!hadSeed || (isLogin && prior.managed_by_checkin === true))) {
        notify(ctx, "Jarvis 登录态已保存", "Egern 已保存一个账号的登录令牌；其后续轮换会静默更新。");
      }
    } else {
      notify(ctx, "Jarvis 令牌未保存", "Egern 脚本存储不可用，请检查计划配置。");
    }
  } catch (_) {
    // Keep the original response unchanged; never log response bodies or tokens.
  }
  return { body };
}
