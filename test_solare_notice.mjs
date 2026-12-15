/** 本地桩：模拟 Egern ctx（notify / http / env / storage），验证提醒脚本能跑通 */
import assert from "node:assert";
import mod from "./solare_manual_notice.js";

function mkCtx({ env = {}, session = null, notifyThrows = false, httpDown = false } = {}) {
  const notes = [];
  const ctx = {
    env,
    notify(o) {
      if (notifyThrows) throw new Error("no-permission");
      notes.push(o);
    },
    http: {
      async get(url, opt) {
        if (httpDown) throw new Error("network down");
        const body = session ? JSON.stringify(session) : JSON.stringify({ csrf: "x", user: null });
        return { status: 200, async text() { return body; } };
      },
    },
  };
  return { ctx, notes };
}

// 1. 正常：双号映射 + 当前浏览器信息 + 通知带 openUrl
{
  const { ctx, notes } = mkCtx({
    env: { SOLARE_SAFARI_ACCOUNT: "zhuceyong55", SOLARE_ALOOK_ACCOUNT: "ayioyayo" },
    session: { user: { username: "zhuceyong55", sun: 27 } },
  });
  const r = await mod(ctx);
  assert.equal(r, true, "应始终返回 true");
  assert.equal(notes.length, 1);
  const n = notes[0];
  assert.match(n.title, /Solare 手动签到/);
  assert.match(n.body, /Safari：zhuceyong55/);
  assert.match(n.body, /Alook：ayioyayo/);
  assert.match(n.body, /27 Sun/);
  assert.equal(n.action.type, "openUrl");
  assert.equal(n.action.url, "https://me.solare.cc/store");
  assert.doesNotMatch(n.body, /失败/);
  console.log("PASS 正常提醒", JSON.stringify(n.body));
}

// 2. 未配置 env：用默认映射，不报错
{
  const { ctx, notes } = mkCtx();
  assert.equal(await mod(ctx), true);
  assert.match(notes[0].body, /Safari：zhuceyong55/);
  assert.match(notes[0].body, /Alook：ayioyayo/);
  console.log("PASS 默认映射");
}

// 3. 网络挂掉：仍要发提醒，不抛错
{
  const { ctx, notes } = mkCtx({ httpDown: true });
  assert.equal(await mod(ctx), true);
  assert.equal(notes.length, 1);
  assert.doesNotMatch(notes[0].body, /当前浏览器/);
  console.log("PASS 网络失败降级");
}

// 4. 通知权限异常：不能让任务崩溃
{
  const { ctx } = mkCtx({ notifyThrows: true });
  assert.equal(await mod(ctx), true);
  console.log("PASS 通知异常兜底");
}

// 5. 没有 ctx.http（Loon/Surge 兼容路径也至少能通知）
{
  const notes = [];
  const ctx = { env: {}, notify: (o) => notes.push(o) };
  assert.equal(await mod(ctx), true);
  assert.equal(notes.length, 1);
  console.log("PASS 无 http 客户端");
}

console.log("\nALL 5 SCENARIOS PASSED");
