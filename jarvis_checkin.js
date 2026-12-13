// Jarvis 公益站每日签到（Egern）
// Environment variable: JARVIS_ACCOUNTS=email:password[,email:password]
// Schedule: daily at 09:10. Route jarvisai.to DIRECT.
// Credentials stay in Egern's local environment; never commit them to GitHub.

const BASE = "https://jarvisai.to";

function readAccounts() {
  const raw = ($environment && $environment.JARVIS_ACCOUNTS) || "";
  return raw.split(",").map(x => x.trim()).filter(Boolean).map(x => {
    const i = x.indexOf(":");
    return i > 0 ? { email: x.slice(0, i).trim(), password: x.slice(i + 1) } : null;
  }).filter(x => x && x.email && x.password);
}

async function request(path, method, body, token) {
  const headers = { "Content-Type": "application/json", "Origin": BASE, "Referer": BASE + "/" };
  if (token) headers.Authorization = "Bearer " + token;
  const resp = await $task.fetch({
    url: BASE + path, method, headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    timeout: 30000
  });
  let json;
  try { json = JSON.parse(resp.body || "{}"); }
  catch (_) { throw new Error("HTTP_" + resp.statusCode + "_BAD_JSON"); }
  if (resp.statusCode < 200 || resp.statusCode >= 300)
    throw new Error("HTTP_" + resp.statusCode + "_CODE_" + (json.code || "unknown"));
  if (json.code !== undefined && json.code !== 0) throw new Error("API_CODE_" + json.code);
  return json.data !== undefined ? json.data : json;
}

async function runAccount(account, index) {
  try {
    const login = await request("/api/v1/auth/login", "POST", {
      email: account.email, password: account.password
    });
    if (!login.access_token) throw new Error("LOGIN_NO_TOKEN");
    const token = login.access_token;
    const status = await request("/perks/api/status", "GET", undefined, token);
    const checkin = status.checkin || {};
    if (checkin.done === true) {
      console.log("Account " + index + ": already checked in; streak " + (checkin.streak || 0) + ".");
      return;
    }
    const result = await request("/perks/api/checkin", "POST", {}, token);
    console.log("Account " + index + ": check-in request completed; streak " + (result.streak || "unknown") + ".");
  } catch (e) {
    // Never log credentials, access tokens, or full server responses.
    console.log("Account " + index + ": failed (" + String(e.message || "ERROR").slice(0, 100) + ").");
  }
}

(async () => {
  const accounts = readAccounts();
  if (!accounts.length) {
    console.log("Missing JARVIS_ACCOUNTS. Set it in Egern's local script environment.");
    $done();
    return;
  }
  for (let i = 0; i < accounts.length; i++) await runAccount(accounts[i], i + 1);
  $done();
})();
