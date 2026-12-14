// Jarvis 公益站签到 · Egern 单文件双模式
// 模式 A（推荐）：手机本机网络用账号密码登录，无需 MITM / 抓包。
//     schedule env: JARVIS_EMAIL_1 / JARVIS_PASSWORD_1（可到 _5）
// 模式 B（A 被 Turnstile 拦住时）：浏览器正常登录后由 HTTP 响应脚本捕获令牌。
//     http_response 与 schedule 必须使用同一个 script_url（本文件），共享本机存储。
// 两种模式共用同一份 refresh-token 链；刷新得到的令牌会立即落库再继续。

const BASE = "https://jarvisai.to";
const TOKEN_PREFIX = "jarvis_auth:";
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function envOf(ctx, key) {
  const v = ctx && ctx.env ? ctx.env[key] : undefined;
  return v === undefined || v === null ? "" : String(v).trim();
}
function readAccounts(ctx) {
  const list = [];
  for (let n = 1; n <= 5; n++) {
    const email = envOf(ctx, "JARVIS_EMAIL_" + n);
    if (!email) continue;
    list.push({ email: email.toLowerCase(), password: envOf(ctx, "JARVIS_PASSWORD_" + n) });
  }
  if (!list.length) {
    envOf(ctx, "JARVIS_EMAILS").split(",").map(x => x.trim()).forEach(x => {
      if (x) list.push({ email: x.toLowerCase(), password: "" });
    });
  }
  return list;
}
function decodeBase64Url(value) {
  const input = String(value || "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  let buffer = 0, bits = 0;
  const bytes = [];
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
    return String((JSON.parse(decodeBase64Url(parts[1])) || {}).email || "").toLowerCase().trim();
  } catch (_) { return ""; }
}
function expFromJwt(token) {
  try { return Number((JSON.parse(decodeBase64Url(String(token).split(".")[1])) || {}).exp || 0); }
  catch (_) { return 0; }
}
function unwrap(json) {
  return json && json.code === 0 && json.data && typeof json.data === "object" ? json.data : json;
}
function notify(ctx, title, body, sound) {
  try {
    if (ctx && typeof ctx.notify === "function") ctx.notify({ title, body, sound: !!sound, duration: 8 });
    else console.log(title + ": " + body);
  } catch (_) { console.log(title + ": " + body); }
}
function getStored(ctx, key) {
  try {
    const raw = ctx && ctx.storage && ctx.storage.get(key);
    return raw ? JSON.parse(String(raw)) : null;
  } catch (_) { return null; }
}
function putStored(ctx, key, value) {
  if (!ctx || !ctx.storage || typeof ctx.storage.set !== "function") throw new Error("EGERN_STORAGE_UNAVAILABLE");
  ctx.storage.set(key, JSON.stringify(value));
}
function safeDetail(json) {
  let s = String((json && (json.message || json.error || json.reason)) || "").replace(/[\r\n]+/g, " ");
  s = s.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]");
  s = s.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[token]");
  return s.slice(0, 120);
}
function buildState(email, access, refresh, managed) {
  return {
    email,
    access_token: String(access || ""),
    refresh_token: String(refresh || ""),
    expires_at: expFromJwt(access),
    updated_at: Math.floor(Date.now() / 1000),
    managed_by_checkin: !!managed
  };
}
async function httpJson(ctx, path, method, body, token) {
  if (!ctx || !ctx.http || typeof ctx.http[method] !== "function") throw new Error("EGERN_HTTP_UNAVAILABLE");
  const headers = {
    Accept: "application/json",
    "User-Agent": UA,
    "Accept-Language": "zh-CN,zh;q=0.9",
    Origin: BASE,
    Referer: BASE + (path.indexOf("/perks/") === 0 ? "/custom/perks" : "/login")
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = "Bearer " + token;
  const resp = await ctx.http[method](BASE + path, {
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    timeout: 30000,
    redirect: "follow"
  });
  const status = Number(resp.status || resp.statusCode || 0);
  let text = "";
  try { text = await resp.text(); } catch (_) {}
  let json = null;
  try { json = JSON.parse(text || "{}"); } catch (_) {}
  return { status, json: json || {}, text };
}

/* ---------- 模式 B：浏览器登录响应捕获 ---------- */
function authKind(url) {
  const m = String(url || "").match(/^https:\/\/(?:www\.)?jarvisai\.to\/api\/v1\/auth\/(login|refresh)\/?(\?.*)?$/i);
  return m ? m[1].toLowerCase() : "";
}
async function captureResponse(ctx) {
  const kind = authKind(ctx && ctx.request && ctx.request.url);
  if (!kind || !ctx.response || typeof ctx.response.text !== "function") return undefined;
  let body = "";
  try { body = await ctx.response.text(); }
  catch (_) { return undefined; }

  let outer = null;
  try { outer = JSON.parse(body || "{}"); } catch (_) { return { body }; }
  const status = Number(ctx.response.status || 0);
  const data = unwrap(outer) || {};
  const access = String(data.access_token || "");
  const refresh = String(data.refresh_token || data.refreshToken || "");
  const email = emailFromJwt(access) || String((data.user && data.user.email) || "").toLowerCase().trim();

  if (status < 200 || status >= 300 || (outer.code !== undefined && outer.code !== 0) || !email || !refresh) {
    if (kind === "login") {
      // 只提示一次失败原因，避免每次登录刷屏
      const key = "jarvis_capture_alert";
      if (!ctx.storage || ctx.storage.get(key) !== "1") {
        if (ctx.storage && typeof ctx.storage.set === "function") ctx.storage.set(key, "1");
        notify(ctx, "Jarvis 未捕获到登录态",
          "捕获钩子已触发但没拿到令牌（HTTP " + status + (safeDetail(outer) ? "：" + safeDetail(outer) : "") +
          "）。若必须过 Turnstile，请改用账号密码模式。", true);
      }
    }
    return { body };
  }

  const prior = getStored(ctx, TOKEN_PREFIX + email) || {};
  if (kind === "refresh" && prior.managed_by_checkin === true) return { body };
  try {
    putStored(ctx, TOKEN_PREFIX + email, buildState(email, access, refresh, false));
    const back = getStored(ctx, TOKEN_PREFIX + email);
    if (!back || back.refresh_token !== refresh) throw new Error("READBACK_MISMATCH");
    if (ctx.storage && typeof ctx.storage.set === "function") ctx.storage.set("jarvis_capture_alert", "0");
    if (!prior.refresh_token || kind === "login") {
      notify(ctx, "Jarvis 登录态已保存", "已写入本机存储；请手动运行一次签到任务完成接管。", false);
    }
  } catch (e) {
    notify(ctx, "Jarvis 令牌存储失败", String(e && e.message || "STORAGE_ERROR").slice(0, 80), true);
  }
  return { body };
}

/* ---------- 模式 A：账号密码登录 ---------- */
async function loginWithPassword(ctx, email, password) {
  const r = await httpJson(ctx, "/api/v1/auth/login", "post", { email, password });
  const d = unwrap(r.json) || {};
  if (r.status >= 200 && r.status < 300 && d.access_token && d.refresh_token) {
    return { ok: true, access: d.access_token, refresh: d.refresh_token };
  }
  const detail = safeDetail(r.json) || ("HTTP " + r.status);
  const captcha = /turnstile|captcha|verification/i.test(detail);
  return { ok: false, captcha, detail };
}

async function resolveToken(ctx, account) {
  // 1) 有密码就先直登（手机本机网络通常不需要人机验证）
  if (account.password) {
    const login = await loginWithPassword(ctx, account.email, account.password);
    if (login.ok) {
      const email = emailFromJwt(login.access) || account.email;
      putStored(ctx, TOKEN_PREFIX + email, buildState(email, login.access, login.refresh, false));
      return { email, access: login.access, refresh: login.refresh, via: "password" };
    }
    if (!login.captcha) throw new Error("登录失败：" + login.detail);
    // 被 Turnstile 拦下则回落到已捕获令牌
  }
  // 2) 回落：浏览器捕获的令牌
  const st = getStored(ctx, TOKEN_PREFIX + account.email);
  if (st && st.refresh_token) return { email: account.email, access: st.access_token, refresh: st.refresh_token, via: "capture" };
  throw new Error("该账号需要先过 Turnstile：请在 Safari 登录一次让 Egern 捕获令牌，或在任务 env 里补上对应的 JARVIS_PASSWORD_N");
}

async function checkOne(ctx, account, index) {
  const auth = await resolveToken(ctx, account);
  let access = auth.access, refresh = auth.refresh;

  // 轮换一次，取得签到端独立令牌链；新令牌必须先落库
  const rot = await httpJson(ctx, "/api/v1/auth/refresh", "post", { refresh_token: refresh });
  const rd = unwrap(rot.json) || {};
  if (rot.status >= 200 && rot.status < 300 && rd.access_token && rd.refresh_token) {
    access = rd.access_token;
    refresh = rd.refresh_token;
  }
  putStored(ctx, TOKEN_PREFIX + auth.email, buildState(auth.email, access, refresh, true));
  const back = getStored(ctx, TOKEN_PREFIX + auth.email);
  if (!back || back.refresh_token !== refresh) throw new Error("ROTATED_TOKEN_NOT_PERSISTED");

  const status = await httpJson(ctx, "/perks/api/status", "get", undefined, access);
  if (status.status === 401) throw new Error("登录态失效，请重新登录一次");
  const c = (unwrap(status.json) || {}).checkin || {};
  if (c.done === true) {
    return "Account " + index + ": 今日已签到（连续 " + (c.streak || 0) + " 天，今日 +$" + (c.amount || 0) + "，来源 " + auth.via + "）";
  }
  const get = await httpJson(ctx, "/perks/api/checkin", "post", {}, access);
  const gd = unwrap(get.json) || {};
  if (get.status >= 200 && get.status < 300) {
    const amount = gd.amount !== undefined ? gd.amount : "?";
    return "Account " + index + ": 签到成功 +$" + amount + "（连续 " + (gd.streak || "?") + " 天，来源 " + auth.via + "）";
  }
  throw new Error("签到失败：" + (safeDetail(get.json) || "HTTP " + get.status));
}

export default async function (ctx) {
  const capture = await captureResponse(ctx);
  if (capture !== undefined) return capture;

  const accounts = readAccounts(ctx);
  if (!accounts.length) {
    const msg = "未配置账号：请在本计划任务的 env 里填 JARVIS_EMAIL_1 / JARVIS_PASSWORD_1。";
    notify(ctx, "Jarvis 签到", msg, true);
    return { ok: false, error: "no accounts" };
  }
  const lines = [];
  for (let i = 0; i < accounts.length; i++) {
    try { lines.push(await checkOne(ctx, accounts[i], i + 1)); }
    catch (e) {
      let reason = String(e && e.message ? e.message : "ERROR");
      reason = reason.split(accounts[i].email).join("[email]");
      if (accounts[i].password) reason = reason.split(accounts[i].password).join("[password]");
      lines.push("Account " + (i + 1) + ": failed (" + reason.slice(0, 220) + ").");
    }
  }
  const failed = lines.filter(x => x.indexOf(": failed (") >= 0).length;
  notify(ctx, failed ? "Jarvis 签到 · 需处理" : "Jarvis 签到", lines.join("\n"), failed > 0);
  return { ok: failed === 0, summary: lines.join(" | ") };
}
