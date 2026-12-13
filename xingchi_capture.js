/**
 * 星驰API 令牌抓取 · Egern / Loon / Surge / QX
 * 【版本 v12 · 账号隔离、首次提示、接管后自动停抓】
 *
 * v12 修复重复提示：首次保存账号令牌时提示一次；浏览器在接管前轮换 RT 时只静默更新。
 * 签到脚本成功刷新并把 seed_from_browser 设为 false 后，本脚本忽略该账号的后续浏览器请求。
 * 用户重新登录时重新捕获该账号令牌，并提示一次；不依赖手动开关来停止常规重复捕获。
 *
 * v11 说明：捕获脚本只读取真实浏览器登录/续期响应，不自行发 refresh 请求。
 * Egern 响应脚本里发 HTTP 请求曾静默失败，因此令牌轮换由定时签到脚本负责。
 * 每个账号按 JWT 邮箱独立存储，避免双账号串号；没有可验证邮箱时不会写入。
 *
 * 首次捕获后，签到脚本第一次运行会立刻 refresh RT，建立自己的令牌链。
 * 浏览器后续退出或会话过期不会影响已接管的签到链。若签到链失效，重新登录即可重新捕获。
 */

var VERSION = "v12";
var AUTH_PREFIX = "xingchi_auth:";
var LEGACY_KEY = "xingchi_auth:captured"; // v9 全局键，仅用于清理
var REGISTRY_KEY = "xingchi_accounts";
var ENABLE_KEY = "xingchi_capture_enabled";

var API_HOSTS = ["https://xingchiapi.com", "https://api.xingchiapi.com"];

function isApiUrl(url) {
  for (var i = 0; i < API_HOSTS.length; i++) {
    if (url.indexOf(API_HOSTS[i]) === 0) return true;
  }
  return false;
}

// 只处理带鉴权的接口，静态资源不进入脚本
function shouldHandle(url) {
  if (!isApiUrl(url)) return false;
  if (url.indexOf("/api/v1/") < 0) return false;
  return url.indexOf("/api/v1/auth/") >= 0 || url.indexOf("/api/v1/user/") >= 0;
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

/* ---------------- 纯 JS base64（不依赖 atob / Buffer） ---------------- */
var B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function b64ToUtf8(input) {
  var str = String(input || "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  var bytes = [];
  var buffer = 0;
  var bits = 0;
  for (var i = 0; i < str.length; i++) {
    var v = B64_CHARS.indexOf(str.charAt(i));
    if (v < 0) continue;
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  var out = "";
  for (var j = 0; j < bytes.length; ) {
    var b = bytes[j++];
    if (b < 0x80) out += String.fromCharCode(b);
    else if (b >= 0xc0 && b < 0xe0 && j < bytes.length)
      out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[j++] & 0x3f));
    else if (b >= 0xe0 && b < 0xf0 && j + 1 < bytes.length)
      out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[j++] & 0x3f) << 6) | (bytes[j++] & 0x3f));
    else if (b >= 0xf0 && j + 2 < bytes.length) {
      var cp = ((b & 0x07) << 18) | ((bytes[j++] & 0x3f) << 12) | ((bytes[j++] & 0x3f) << 6) | (bytes[j++] & 0x3f);
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

/** 从 JWT 里取邮箱。取不到返回空串 —— 绝不回退到「上次那个账号」。 */
function emailFromToken(token) {
  try {
    var parts = String(token || "").split(".");
    if (parts.length < 2) return "";
    var payload = JSON.parse(b64ToUtf8(parts[1])) || {};
    return String(payload.email || "").toLowerCase().trim();
  } catch (e) {
    return "";
  }
}

/* ---------------- 存储（Egern ctx.storage，兼容其它客户端） ---------------- */
function readRaw(ctx, key) {
  try {
    if (ctx && ctx.storage && typeof ctx.storage.get === "function") return ctx.storage.get(key);
  } catch (e) {}
  try {
    if (typeof $persistentStore !== "undefined") return $persistentStore.read(key);
    if (typeof $prefs !== "undefined") return $prefs.valueForKey(key);
  } catch (e) {}
  return null;
}

function writeRaw(ctx, text, key) {
  try {
    if (ctx && ctx.storage && typeof ctx.storage.set === "function") {
      ctx.storage.set(key, String(text));
      return;
    }
  } catch (e) {}
  try {
    if (typeof $persistentStore !== "undefined") $persistentStore.write(String(text), key);
    else if (typeof $prefs !== "undefined") $prefs.setValueForKey(String(text), key);
  } catch (e) {}
}

function deleteRaw(ctx, key) {
  try {
    if (ctx && ctx.storage && typeof ctx.storage.delete === "function") {
      ctx.storage.delete(key);
      return;
    }
  } catch (e) {}
  try {
    if (typeof $persistentStore !== "undefined") $persistentStore.write(null, key);
    else if (typeof $prefs !== "undefined") $prefs.removeValueForKey(key);
  } catch (e) {}
}

function parseSwitch(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  var s = String(value).trim().toLowerCase();
  if (s === "on" || s === "1" || s === "true" || s === "yes") return true;
  if (s === "off" || s === "0" || s === "false" || s === "no") return false;
  return null;
}

function readSwitch(ctx) {
  // Profile env_schema is the user-facing control. Mirror its explicit value
  // into local storage so the choice survives script contexts without ctx.env.
  var envValue = ctx && ctx.env ? parseSwitch(ctx.env.XINGCHI_CAPTURE) : null;
  if (envValue !== null) {
    writeRaw(ctx, envValue ? "1" : "0", ENABLE_KEY);
    return envValue;
  }
  var stored = parseSwitch(readRaw(ctx, ENABLE_KEY));
  return stored === null ? true : stored;
}

function loadState(ctx, email) {
  var text = readRaw(ctx, AUTH_PREFIX + email);
  if (!text) return null;
  try {
    var o = JSON.parse(text);
    return o && typeof o === "object" ? o : null;
  } catch (e) {
    return null;
  }
}

function readRegistry(ctx) {
  var v = readRaw(ctx, REGISTRY_KEY);
  if (!v) return [];
  try {
    var arr = JSON.parse(v);
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function registerAccount(ctx, email) {
  var id = String(email || "").toLowerCase().trim();
  if (!id) return;
  var list = readRegistry(ctx);
  var changed = false;
  if (list.indexOf(id) < 0) {
    list.push(id);
    changed = true;
  }
  // 清掉历史遗留的全局键（v9 串号元凶）
  if (readRaw(ctx, LEGACY_KEY) !== null && readRaw(ctx, LEGACY_KEY) !== undefined) {
    deleteRaw(ctx, LEGACY_KEY);
    changed = true;
  }
  if (changed) writeRaw(ctx, JSON.stringify(list), REGISTRY_KEY);
}

/* ---------------- 通知 ---------------- */
function notifyUser(ctx, title, body, silent) {
  console.log("星驰抓取[" + VERSION + "]：" + title + " — " + String(body).replace(/\n/g, " "));
  try {
    if (ctx && typeof ctx.notify === "function") {
      ctx.notify({ title: title, body: body, sound: silent ? false : true });
      return;
    }
  } catch (e) {}
  try {
    if (typeof $notification !== "undefined") $notification.post(title, "", body);
    else if (typeof $notify !== "undefined") $notify(title, "", body);
  } catch (e) {}
}

/* ---------------- 请求头读取 ---------------- */
function readHeader(headers, name) {
  if (!headers) return "";
  try {
    if (typeof headers.get === "function") {
      var hv = headers.get(name);
      if (hv) return String(hv);
    }
  } catch (e) {}
  var lower = String(name).toLowerCase();
  for (var k in headers) {
    if (String(k).toLowerCase() === lower) {
      var val = headers[k];
      return val === null || val === undefined ? "" : String(val);
    }
  }
  return "";
}

function bearer(headers) {
  var raw = readHeader(headers, "authorization");
  if (!raw) return "";
  var m = String(raw).match(/Bearer\s+(.+)$/i);
  return m ? m[1].trim() : String(raw).trim();
}

/* ---------------- 核心：从一次请求/响应里提取令牌 ---------------- */
function unwrap(payload) {
  if (payload && typeof payload === "object" && "code" in payload && payload.data) return payload.data;
  return payload;
}

/**
 * 返回 { changed, email }
 * 只读，不发任何网络请求（v10 的接管请求在 Egern 响应脚本里不生效）。
 */
function harvest(ctx, url, headers, respBody, phase) {
  if (!url || !shouldHandle(url)) return { changed: false, email: "" };
  if (!readSwitch(ctx)) return { changed: false, email: "" };

  var at = "";
  var rt = "";

  // ① 请求头里的 Authorization（浏览器每次调 /user/* 都会带，最稳的来源）
  var hdrToken = bearer(headers);
  if (hdrToken && hdrToken.split(".").length >= 2) at = hdrToken;

  // ② 响应体里的 access_token / refresh_token（登录、续期时出现）
  if (respBody && url.indexOf("/api/v1/auth/") >= 0) {
    try {
      var payload = unwrap(JSON.parse(respBody)) || {};
      if (payload.access_token) at = String(payload.access_token);
      var r = payload.refresh_token || payload.refreshToken || payload.rt;
      if (r) rt = String(r);
    } catch (e) {
      // 非 JSON（错误页等），忽略
    }
  }

  if (!at && !rt) return { changed: false, email: "" };

  // 邮箱只从 access_token 里取（RT 是不透明字符串，解不出邮箱）
  var email = emailFromToken(at);

  // 请求头来源时若不像是 JWT，放弃（避免把别的东西当令牌）
  if (phase === "request" && !email) return { changed: false, email: "" };

  if (!email) {
    // Do not notify repeatedly for responses without a decodable account token.
    return { changed: false, email: "" };
  }

  var prev = loadState(ctx, email) || {};
  var isLogin = url.indexOf("/api/v1/auth/login") >= 0;
  // Once the scheduled check-in script has rotated this account into its own
  // token chain, ignore browser refreshes. A later explicit login can re-seed it.
  if (prev.seed_from_browser === false && !isLogin) return { changed: false, email: email };
  var next = {
    access_token: at || String(prev.access_token || ""),
    refresh_token: rt || String(prev.refresh_token || ""),
    expires_at: prev.expires_at || 0,
    email: email,
    updated_at: nowSec(),
  };
  // AT 从 JWT 的 exp 里取真实过期时间；取不到就按 24h 估
  try {
    var pl = JSON.parse(b64ToUtf8(String(next.access_token).split(".")[1])) || {};
    if (pl.exp) next.expires_at = Number(pl.exp);
  } catch (e) {}
  if (!next.expires_at) next.expires_at = nowSec() + 86400;

  var changed = false;
  if (next.access_token !== String(prev.access_token || "")) changed = true;
  if (rt && next.refresh_token !== String(prev.refresh_token || "")) changed = true;
  // A manual browser login starts a new seed. Browser refreshes update the
  // seed silently until the scheduled check-in script takes over the chain.
  if (isLogin && rt) next.seed_from_browser = true;
  else if (rt && next.refresh_token !== String(prev.refresh_token || "")) next.seed_from_browser = true;
  else if (prev.seed_from_browser) next.seed_from_browser = true;

  if (!changed) return { changed: false, email: email };

  var firstCapture = !prev.refresh_token && !!next.refresh_token;
  var freshLoginAfterTakeover = isLogin && prev.seed_from_browser === false;
  writeRaw(ctx, JSON.stringify(next), AUTH_PREFIX + email);
  registerAccount(ctx, email);

  if (firstCapture || freshLoginAfterTakeover) {
    var bits = [];
    if (next.access_token) bits.push("access_token 有");
    if (next.refresh_token) bits.push("refresh_token 有");
    notifyUser(
      ctx,
      "星驰Token已抓取 " + VERSION,
      email + " 登录态已保存（" + bits.join(" / ") + "）。后续令牌轮换静默更新；签到脚本接管后会自动停止抓取。"
    );
  }
  return { changed: true, email: email };
}

/* ---------------- Egern 入口 ---------------- */
export default async function (ctx) {
  if (!ctx) return;

  var url = (ctx.request && ctx.request.url) || readHeader({}, "") || "";
  var headers = (ctx.request && ctx.request.headers) || {};

  // 响应脚本：读 body（需要 body_required: true）
  if (ctx.response && typeof ctx.response.text === "function") {
    var body = "";
    try {
      body = await ctx.response.text();
    } catch (e) {
      body = "";
    }
    harvest(ctx, url, headers, body, "response");
    return { body: body }; // 原样回传，不改包
  }

  // 请求脚本：只读 header，不碰 body
  harvest(ctx, url, headers, "", "request");
  return;
}

/* ---------------- Loon / Surge / QX 兼容 ---------------- */
try {
  if (typeof $request !== "undefined" && $request && $request.url) {
    var gBody = typeof $response !== "undefined" && $response ? $response.body || "" : "";
    var gPhase = gBody ? "response" : "request";
    harvest(null, $request.url, $request.headers || {}, gBody, gPhase);
    if (typeof $done === "function") $done(gBody ? { body: gBody } : {});
  }
} catch (e) {}
