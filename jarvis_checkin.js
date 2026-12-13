// Jarvis 公益站每日签到（Egern）
// Environment variable: JARVIS_ACCOUNTS=email:password[,email:password]
// Schedule: daily at 09:10. Route jarvisai.to DIRECT.
// Credentials stay in Egern's local environment; never commit them to GitHub.

const BASE = "https://jarvisai.to";

function readAccounts(ctx) {
  // Egern schedule scripts receive variables through ctx.env.
  const raw = ctx && ctx.env && ctx.env.JARVIS_ACCOUNTS
    ? String(ctx.env.JARVIS_ACCOUNTS).trim()
    : "";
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
  if (statusCode < 200 || statusCode >= 300)
    throw new Error("HTTP_" + statusCode + "_CODE_" + (json.code || "unknown"));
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
    // Never log credentials, access tokens, or full server responses.
    console.log("Account " + index + ": failed (" + String(e.message || "ERROR").slice(0, 100) + ").");
  }
}

export default async function (ctx) {
  const accounts = readAccounts(ctx);
  if (!accounts.length) {
    const message = "Missing JARVIS_ACCOUNTS. Add it under this schedule's env settings.";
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
