// Jarvis 公益站每日签到（Egern）
// Egern schedule env: JARVIS_EMAIL_1 / JARVIS_PASSWORD_1 (and _2, _3, ...).
// Single account may use JARVIS_EMAIL / JARVIS_PASSWORD.
// Legacy combined format JARVIS_ACCOUNTS=email:password[,email:password] is supported.

const BASE = "https://jarvisai.to";

function readAccounts(ctx) {
  // Egern schedule scripts receive variables through ctx.env.
  const env = ctx && ctx.env ? ctx.env : {};
  const accounts = [];
  for (let n = 1; n <= 5; n++) {
    const email = env["JARVIS_EMAIL_" + n];
    const password = env["JARVIS_PASSWORD_" + n];
    if (email && password) accounts.push({ email: String(email).trim(), password: String(password) });
  }
  if (!accounts.length && env.JARVIS_EMAIL && env.JARVIS_PASSWORD) {
    accounts.push({ email: String(env.JARVIS_EMAIL).trim(), password: String(env.JARVIS_PASSWORD) });
  }
  if (accounts.length) return accounts;

  // Backward-compatible combined value. Separate variables are recommended,
  // since they also support passwords containing commas or colons.
  const raw = env.JARVIS_ACCOUNTS ? String(env.JARVIS_ACCOUNTS).trim() : "";
  return raw.split(",").map(x => x.trim()).filter(Boolean).map(x => {
    const i = x.indexOf(":");
    return i > 0 ? { email: x.slice(0, i).trim(), password: x.slice(i + 1) } : null;
  }).filter(x => x && x.email && x.password);
}

async function request(ctx, path, method, body, token) {
  const headers = { Accept: "application/json", "Content-Type": "application/json", "Origin": BASE, "Referer": BASE + "/" };
  if (token) headers.Authorization = "Bearer " + token;
  const payload = body === undefined ? undefined : JSON.stringify(body);
  if (!ctx || !ctx.http || typeof ctx.http[method.toLowerCase()] !== "function") {
    throw new Error("EGERN_HTTP_UNAVAILABLE");
  }
  const resp = await ctx.http[method.toLowerCase()](BASE + path, {
    headers, body: payload, timeout: 30000, redirect: "manual"
  });
  const statusCode = Number(resp.status || resp.statusCode || 0);
  let text = "";
  try { text = await resp.text(); } catch (_) {}
  let json;
  try { json = JSON.parse(text || "{}"); }
  catch (_) { throw new Error("HTTP_" + statusCode + "_BAD_JSON"); }
  if (statusCode < 200 || statusCode >= 300) {
    const detail = String(json.message || json.error || "").replace(/[\r\n]+/g, " ").slice(0, 140);
    throw new Error("HTTP_" + statusCode + "_CODE_" + (json.code || "unknown") + (detail ? "_" + detail : ""));
  }
  if (json.code !== undefined && json.code !== 0) throw new Error("API_CODE_" + json.code);
  return json.data !== undefined ? json.data : json;
}

async function runAccount(ctx, account, index) {
  try {
    const login = await request(ctx, "/api/v1/auth/login", "POST", {
      email: account.email, password: account.password
    });
    if (!login.access_token) throw new Error("LOGIN_NO_TOKEN");
    const token = login.access_token;
    const status = await request(ctx, "/perks/api/status", "GET", undefined, token);
    const checkin = status.checkin || {};
    if (checkin.done === true) {
      console.log("Account " + index + ": already checked in; streak " + (checkin.streak || 0) + ".");
      return;
    }
    const result = await request(ctx, "/perks/api/checkin", "POST", {}, token);
    console.log("Account " + index + ": check-in request completed; streak " + (result.streak || "unknown") + ".");
  } catch (e) {
    // Mask credentials in any service-provided message before logging.
    let reason = String(e.message || "ERROR");
    for (const secret of [account.email, account.password]) {
      if (secret) reason = reason.split(secret).join("[redacted]");
    }
    reason = reason.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[token]");
    console.log("Account " + index + ": failed (" + reason.slice(0, 180) + ").");
  }
}

export default async function (ctx) {
  const accounts = readAccounts(ctx);
  if (!accounts.length) {
    const message = "Missing Jarvis credentials. Set JARVIS_EMAIL_1/JARVIS_PASSWORD_1 (and optionally _2, _3...) under this schedule's env settings.";
    console.log(message);
    if (ctx && typeof ctx.notify === "function") {
      try { ctx.notify({ title: "Jarvis check-in", body: message }); } catch (_) {}
    }
    return { ok: false, error: "no accounts" };
  }
  for (let i = 0; i < accounts.length; i++) {
    await runAccount(ctx, accounts[i], i + 1);
  }
  return { ok: true, accounts: accounts.length };
}
