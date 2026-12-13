// Jarvis daily check-in for Egern.
// Login is performed in a real browser to complete Turnstile; this script uses
// refresh tokens captured locally by jarvis_capture.js and rotates them daily.
// Schedule env: JARVIS_EMAIL_1, JARVIS_EMAIL_2, ... (email addresses only).

const BASE = "https://jarvisai.to";
const PREFIX = "jarvis_auth:";

function envOf(ctx, key) {
  const v = ctx && ctx.env ? ctx.env[key] : undefined;
  return v === undefined || v === null ? "" : String(v).trim();
}
function accountEmails(ctx) {
  const out = [];
  for (let n = 1; n <= 5; n++) {
    const email = envOf(ctx, "JARVIS_EMAIL_" + n).toLowerCase();
    if (email && out.indexOf(email) < 0) out.push(email);
  }
  if (!out.length) {
    const raw = envOf(ctx, "JARVIS_EMAILS");
    raw.split(",").map(x => x.trim().toLowerCase()).filter(Boolean).forEach(x => {
      if (out.indexOf(x) < 0) out.push(x);
    });
  }
  return out;
}
function unwrap(json) {
  return json && json.data && typeof json.data === "object" ? json.data : json;
}
function readState(ctx, email) {
  try {
    const raw = ctx && ctx.storage && ctx.storage.get(PREFIX + email);
    return raw ? JSON.parse(String(raw)) : null;
  } catch (_) { return null; }
}
function writeState(ctx, email, state) {
  if (!ctx || !ctx.storage || typeof ctx.storage.set !== "function") throw new Error("EGERN_STORAGE_UNAVAILABLE");
  ctx.storage.set(PREFIX + email, JSON.stringify(state));
}
function safeDetail(json) {
  let s = String((json && (json.message || json.error || json.reason)) || "").replace(/[\r\n]+/g, " ");
  s = s.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]");
  s = s.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[token]");
  return s.slice(0, 140);
}
async function request(ctx, path, method, body, token) {
  if (!ctx || !ctx.http || typeof ctx.http[method] !== "function") throw new Error("EGERN_HTTP_UNAVAILABLE");
  const headers = { Accept: "application/json", "Origin": BASE, "Referer": BASE + "/perks/" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = "Bearer " + token;
  const resp = await ctx.http[method](BASE + path, {
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    timeout: 30000,
    redirect: "manual"
  });
  const status = Number(resp.status || resp.statusCode || 0);
  let text = "";
  try { text = await resp.text(); } catch (_) {}
  let json;
  try { json = JSON.parse(text || "{}"); }
  catch (_) { throw new Error("HTTP_" + status + "_BAD_JSON"); }
  if (status < 200 || status >= 300) {
    const detail = safeDetail(json);
    throw new Error("HTTP_" + status + "_CODE_" + (json.code || "unknown") + (detail ? "_" + detail : ""));
  }
  if (json.code !== undefined && json.code !== 0) {
    const detail = safeDetail(json);
    throw new Error("API_CODE_" + json.code + (detail ? "_" + detail : ""));
  }
  return unwrap(json) || {};
}
function notify(ctx, title, body, sound) {
  try {
    if (ctx && typeof ctx.notify === "function") ctx.notify({ title, body, sound: !!sound });
    else console.log(title + ": " + body);
  } catch (_) { console.log(title + ": " + body); }
}
async function checkOne(ctx, email, index) {
  const state = readState(ctx, email);
  if (!state || !state.refresh_token) throw new Error("NO_CAPTURED_SESSION: sign in in a browser with Egern capture enabled");

  // Refresh tokens rotate; persist the replacement immediately, before check-in.
  const refreshed = await request(ctx, "/api/v1/auth/refresh", "post", { refresh_token: state.refresh_token });
  if (!refreshed.access_token) throw new Error("REFRESH_NO_ACCESS_TOKEN");
  const next = {
    email,
    access_token: refreshed.access_token,
    refresh_token: refreshed.refresh_token || state.refresh_token,
    updated_at: Math.floor(Date.now() / 1000),
    managed_by_checkin: true
  };
  writeState(ctx, email, next);

  const status = await request(ctx, "/perks/api/status", "get", undefined, next.access_token);
  const c = status.checkin || {};
  if (c.done === true) return "Account " + index + ": already checked in; streak " + (c.streak || 0) + ".";

  const result = await request(ctx, "/perks/api/checkin", "post", {}, next.access_token);
  return "Account " + index + ": check-in completed; streak " + (result.streak || "unknown") + ".";
}

export default async function (ctx) {
  const emails = accountEmails(ctx);
  if (!emails.length) {
    const msg = "Set JARVIS_EMAIL_1 (and optionally _2, etc.) in this schedule's env.";
    notify(ctx, "Jarvis check-in", msg, true);
    return { ok: false, error: "no account emails" };
  }
  const lines = [];
  for (let i = 0; i < emails.length; i++) {
    try { lines.push(await checkOne(ctx, emails[i], i + 1)); }
    catch (e) {
      let reason = String(e && e.message ? e.message : "ERROR");
      reason = reason.split(emails[i]).join("[email]");
      lines.push("Account " + (i + 1) + ": failed (" + reason.slice(0, 180) + ").");
    }
  }
  const failures = lines.filter(x => x.indexOf(": failed (") >= 0).length;
  notify(ctx, failures ? "Jarvis check-in · attention" : "Jarvis check-in", lines.join("\n"), failures > 0);
  return { ok: failures === 0, summary: lines.join(" | ") };
}
