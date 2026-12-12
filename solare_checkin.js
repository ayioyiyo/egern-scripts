/**
 * Solare 每日自动签到 · Egern 定时脚本 v1
 * 站点：https://me.solare.cc
 *
 * 用法（Profile.yaml → scriptings）：
 *   scriptings:
 *     - schedule:
 *         name: "Solare 签到"
 *         cron: "10 9,21 * * *"
 *         script_url: "<raw 直链>"
 *         timeout: 120
 *         env:
 *           SOLARE_ACCOUNTS: "zhuceyong55:密码1,ayioyayo@gmail.com:密码2"
 *
 * 重要：站点封机房/代理 IP，请求必须走手机本机出口。
 * 在 Egern 规则里加：DOMAIN-SUFFIX,solare.cc,DIRECT
 *
 * 流程：GET /api/session 取 csrf → POST /api/auth/login →
 *       GET /api/session 刷新 csrf → POST /api/billing/daily
 * cookie 手动管理（捕获 set-cookie，逐请求携带）。
 * 已领过返回冷却提示，视为正常，不报失败。
 */

const VERSION = "v2";
const BASE = "https://me.solare.cc/api";
const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function notifyMsg(ctx, title, body, subtitle, sound) {
  try {
    if (ctx && typeof ctx.notify === "function") {
      ctx.notify({ title, subtitle: subtitle || "", body, sound: sound ? "default" : undefined });
    } else if (typeof $notification !== "undefined" && $notification.post) {
      $notification.post(title, subtitle || "", body);
    } else if (typeof $notify !== "undefined") {
      $notify(title, subtitle || "", body);
    } else {
      console.log(title + " | " + body);
    }
  } catch (e) {
    console.log(title + " | " + body);
  }
}

function envOf(ctx, key) {
  const v = ctx && ctx.env ? ctx.env[key] : undefined;
  return v === undefined || v === null ? "" : String(v).trim();
}

/** 从响应头里收集 set-cookie，合并进 cookie 字典 */
function harvestCookies(headers, jar) {
  if (!headers) return;
  let raw = [];
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === "set-cookie") {
      const v = headers[k];
      if (Array.isArray(v)) raw = raw.concat(v);
      else raw.push(String(v));
    }
  }
  for (const item of raw) {
    // 可能是多 cookie 合并串，按 ", name=" 边界粗拆
    const parts = String(item).split(/,(?=[^ ;]+=)/);
    for (const p of parts) {
      const kv = p.split(";")[0];
      const eq = kv.indexOf("=");
      if (eq > 0) {
        const name = kv.slice(0, eq).trim();
        const val = kv.slice(eq + 1).trim();
        if (val === "" || /expires=thu, 01 jan 1970/i.test(p)) delete jar[name];
        else jar[name] = val;
      }
    }
  }
}

function cookieHeader(jar) {
  return Object.keys(jar).map((k) => k + "=" + jar[k]).join("; ");
}

/** 统一 HTTP：Egern ctx.http 优先，$httpClient 兜底；返回 headers 供 cookie 收割 */
async function request(ctx, method, path, jar, csrf, body) {
  const url = BASE + path;
  const headers = { Accept: "application/json", "User-Agent": UA };
  const ck = cookieHeader(jar);
  if (ck) headers["Cookie"] = ck;
  if (csrf) headers["X-CSRF-Token"] = csrf;
  let payload;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  if (ctx && ctx.http && typeof ctx.http[method] === "function") {
    try {
      const resp = await ctx.http[method](url, {
        headers, body: payload, timeout: 45000, redirect: "manual",
      });
      let h = {};
      try {
        if (resp.headers) {
          if (typeof resp.headers.forEach === "function") resp.headers.forEach((v, k) => { h[k] = v; });
          else h = resp.headers;
        }
      } catch (e) {}
      harvestCookies(h, jar);
      const text = await resp.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) {}
      return { status: resp.status, data, text };
    } catch (e) {
      return { status: 0, data: null, text: "", error: String(e && e.message ? e.message : e) };
    }
  }

  if (typeof $httpClient !== "undefined" && typeof $httpClient[method] === "function") {
    return new Promise((resolve) => {
      const opt = { url, headers, timeout: 45 };
      if (payload !== undefined) opt.body = payload;
      $httpClient[method](opt, (error, response, data) => {
        if (error) return resolve({ status: 0, data: null, text: "", error: String(error) });
        const h = (response && (response.headers || response.header)) || {};
        harvestCookies(h, jar);
        const text = typeof data === "string" ? data : JSON.stringify(data == null ? null : data);
        let parsed = null;
        try { parsed = text ? JSON.parse(text) : null; } catch (e) {}
        resolve({ status: Number((response && (response.status || response.statusCode)) || 0), data: parsed, text });
      });
    });
  }
  return { status: 0, data: null, text: "", error: "无可用 HTTP 客户端" };
}

async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** 带重试的请求：网络错误/超时/空响应时重发一次 */
async function reqRetry(ctx, method, path, jar, csrf, body, tries) {
  const n = tries || 2;
  let r;
  for (let i = 0; i < n; i++) {
    r = await request(ctx, method, path, jar, csrf, body);
    if (r.status !== 0) return r;
    if (i < n - 1) await sleep(3000);
  }
  return r;
}

async function checkinOne(ctx, login, password) {
  const jar = {};
  // 1. 游客会话取 csrf
  let r = await reqRetry(ctx, "get", "/session", jar);
  if (r.status !== 200 || !r.data || !r.data.csrf) {
    return { ok: false, name: login, msg: "会话接口失败 " + (r.error || "HTTP " + r.status) };
  }
  // 2. 登录
  r = await reqRetry(ctx, "post", "/auth/login", jar, r.data.csrf, { login, password });
  if (r.status !== 200 || !r.data || !r.data.user) {
    const e = (r.data && r.data.error) || r.error || "HTTP " + r.status;
    return { ok: false, name: login, msg: "登录失败：" + e };
  }
  const name = r.data.user.username || login;
  // 3. 登录后刷新 csrf
  r = await reqRetry(ctx, "get", "/session", jar);
  let csrf = r.data && r.data.csrf;
  let sun = r.data && r.data.user ? r.data.user.sun : "?";
  if (!csrf) return { ok: false, name, msg: "登录后取 csrf 失败" };
  // 4. 签到（session 过期自动刷新 csrf 重试一次）
  r = await reqRetry(ctx, "post", "/billing/daily", jar, csrf, {});
  if (r.status !== 200 && /expired|session/i.test((r.data && r.data.error) || r.error || "")) {
    const s2 = await reqRetry(ctx, "get", "/session", jar);
    if (s2.data && s2.data.csrf) {
      csrf = s2.data.csrf;
      if (s2.data.user) sun = s2.data.user.sun;
      await sleep(2000);
      r = await reqRetry(ctx, "post", "/billing/daily", jar, csrf, {});
    }
  }
  if (r.status === 200 && r.data && r.data.claimed) {
    const amt = r.data.claimed.amount != null ? r.data.claimed.amount : "?";
    return { ok: true, claimed: true, name, msg: "签到成功 +" + amt + " Sun（原余额 " + sun + "）" };
  }
  const err = (r.data && r.data.error) || r.error || "HTTP " + r.status;
  if (/ready in|cooldown|already|wait/i.test(err)) {
    return { ok: true, claimed: false, name, msg: "今日已领（" + err + "），余额 " + sun };
  }
  return { ok: false, name, msg: "签到失败：" + err + "（余额 " + sun + "）" };
}

export default async function (ctx) {
  const title = "Solare 签到 " + VERSION;
  const raw = envOf(ctx, "SOLARE_ACCOUNTS");
  const pairs = raw.split(",").map((s) => s.trim()).filter((s) => s.indexOf(":") > 0);
  if (!pairs.length) {
    notifyMsg(ctx, title, "未配置 SOLARE_ACCOUNTS（格式 user:pass,user2:pass2）", "配置错误", true);
    return { ok: false, error: "no accounts" };
  }
  const results = [];
  for (const p of pairs) {
    const i = p.indexOf(":");
    const login = p.slice(0, i).trim();
    const pw = p.slice(i + 1).trim();
    try {
      results.push(await checkinOne(ctx, login, pw));
    } catch (e) {
      results.push({ ok: false, name: login, msg: "异常：" + String(e && e.message ? e.message : e) });
    }
    if (results.length < pairs.length) await sleep(2500); // 错开双号，降低同刻并发抖动
  }
  const failed = results.filter((r) => !r.ok);
  const claimed = results.filter((r) => r.claimed);
  const lines = results.map((r) => r.name + "：" + r.msg);
  notifyMsg(
    ctx,
    title + (failed.length ? " · 需处理" : ""),
    lines.join("\n"),
    claimed.length ? "已签到" : failed.length ? "有失败" : "今日已完成",
    failed.length > 0
  );
  return { ok: failed.length === 0, summary: lines.join(" | ") };
}