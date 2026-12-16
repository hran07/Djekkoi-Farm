// node --test supabase/edge.test.mjs (Node 24). All network calls are mocks.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";

const source = stripTypeScriptTypes(
  readFileSync(new URL("./functions/chat/index.ts", import.meta.url), "utf8"),
);
const hook = "test-only-".repeat(4);
function setup() {
  const env = {
    SUPABASE_URL: "https://test.supabase.co",
    CHAT_HOOK_SECRET: hook,
    SUPABASE_SECRET_KEYS: '{"default":"sb_secret_test"}',
    SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_test"}',
  };
  const finished = [];
  const sent = [];
  let handler;
  async function fetch(url, init) {
    const body = init.body && JSON.parse(init.body);
    if (url.endsWith("/farm_identity")) {
      assert.equal(init.headers.apikey, "sb_publishable_test");
      return init.headers.Authorization === "Bearer firebase-token"
        ? Response.json("buyer")
        : new Response(null, { status: 401 });
    }
    if (url.startsWith("https://firestore.googleapis.com/")) {
      assert.equal(init.headers.Authorization, "Bearer firebase-token");
      return Response.json({
        fields: {
          userId: { stringValue: "seller" },
          varietas: { stringValue: "Kohaku" },
        },
      });
    }
    if (url.includes("/rpc/")) {
      assert.equal(init.headers.apikey, "sb_secret_test");
    }
    if (url.endsWith("/farm_open")) return Response.json(body);
    if (url.endsWith("/farm_claim")) {
      return Response.json([
        {
          id: "1",
          room: "room",
          token: "device",
          ticket: null,
          title: "A",
          body: "Halo",
        },
        { id: "2", ticket: "old" },
      ]);
    }
    if (url.endsWith("/send")) {
      sent.push(...body);
      return Response.json({ data: [{ status: "ok", id: "new" }] });
    }
    if (url.endsWith("/getReceipts")) {
      assert.deepEqual(body.ids, ["old"]);
      return Response.json({
        data: {
          old: { status: "error", details: { error: "DeviceNotRegistered" } },
        },
      });
    }
    if (url.endsWith("/farm_finish")) {
      finished.push(...body.p_results);
      return new Response(null, { status: 204 });
    }
    throw new Error("Unexpected request");
  }
  runInNewContext(source, {
    Deno: {
      env: { get: (k) => env[k] },
      serve: (fn) => {
        handler = fn;
      },
    },
    fetch,
    Response,
    AbortSignal,
  });
  const request = (body, headers = {}) =>
    handler(
      new Request("https://test.invalid", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      }),
    );
  return { request, finished, sent };
}
test("Reject unknown caller, forged seller and unsigned webhook", async () => {
  const { request, sent } = setup();
  const open = { action: "open", seller: "fake", product: "fish" };
  assert.equal(
    (await request(open, { Authorization: "Bearer bad" })).status,
    403,
  );
  assert.equal(
    (await request(open, { Authorization: "Bearer firebase-token" })).status,
    403,
  );
  assert.equal((await request({ action: "deliver" })).status, 403);
  assert.equal(sent.length, 0);
});
test("Use verified buyer and marketplace fields", async () => {
  const { request } = setup();
  const result = await request({
    action: "open",
    product: "fish",
    seller: "seller",
    buyer: "fake",
    variety: "fake",
  }, { Authorization: "Bearer firebase-token" });
  assert.equal(result.status, 200);
  const data = await result.json();
  assert.equal(data.p_buyer, "buyer");
  assert.equal(data.p_variety, "Kohaku");
});
test("Send to registered device, deep link, store ticket and remove invalid device", async () => {
  const { request, sent, finished } = setup();
  assert.equal(
    (await request({ action: "deliver" }, { "x-chat-hook": hook })).status,
    200,
  );
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "device");
  assert.deepEqual(sent[0].data, { screen: "chat", conversationId: "room" });
  assert.equal(finished.find((r) => r.id === "1").ticket, "new");
  assert.equal(
    finished.find((r) => r.id === "2").status,
    "DeviceNotRegistered",
  );
});
