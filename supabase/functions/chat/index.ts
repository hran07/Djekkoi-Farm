// Supabase Edge Function. No Firebase service account is required.
const url = Deno.env.get("SUPABASE_URL")!;
const admin =
  JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default ||
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const client =
  JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default ||
  Deno.env.get("SUPABASE_ANON_KEY");
if (!admin || !client || !url) {
  throw new Error("Missing Supabase configuration");
}
const hook = Deno.env.get("CHAT_HOOK_SECRET");
const expoKey = Deno.env.get("EXPO_ACCESS_TOKEN");
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: cors });

async function rpc(name: string, body: object, bearer?: string) {
  const response = await fetch(url + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: {
      apikey: bearer ? client : admin,
      ...(bearer
        ? { Authorization: bearer }
        : admin.startsWith("sb_secret_")
        ? {}
        : { Authorization: "Bearer " + admin }),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(name + " HTTP " + response.status);
  return response.status === 204 ? null : response.json();
}

async function openRoom(auth: string, product: unknown, seller: unknown) {
  if (
    !auth.startsWith("Bearer ") || typeof product !== "string" ||
    !product || product.length > 512 || /[/\\]/.test(product) ||
    /^\.{1,2}$/.test(product)
  ) {
    return reply({ error: "Invalid request" }, 400);
  }
  // Supabase verifies Firebase's signature. Read the listing under the same
  // user's Firestore rules, never trusting the seller/name passed by the client.
  const me = await rpc("farm_identity", {}, auth).catch(() => null);
  if (!me || me === seller) return reply({ error: "Forbidden" }, 403);
  async function fields(collection: string, id: string) {
    const response = await fetch(
      "https://firestore.googleapis.com/v1/projects/djekkoi-farm/databases/(default)/documents/" +
        collection + "/" + encodeURIComponent(id),
      { headers: { Authorization: auth }, signal: AbortSignal.timeout(8000) },
    );
    if (response.status === 404) return {};
    if (!response.ok) throw new Error("Firestore HTTP " + response.status);
    return (await response.json()).fields;
  }
  const [item, profile] = await Promise.all([
    fields("marketplace_products", product),
    fields("users", me),
  ]);
  if (
    !seller || seller !== item.userId?.stringValue ||
    item.display?.booleanValue === false
  ) {
    return reply({ error: "Produk tidak tersedia" }, 403);
  }
  return reply(
    await rpc("farm_open", {
      p_buyer: me,
      p_seller: seller,
      p_buyer_name: profile.name?.stringValue || "Pembeli",
      p_seller_name: item.sellerName?.stringValue || "Penjual",
      p_product: product,
      p_variety: item.varietas?.stringValue || "Ikan Koi",
    }),
  );
}

type Job = {
  id: string;
  token: string;
  ticket: string | null;
  room: string;
  title: string;
  body: string;
};
type Receipt = { status: string; id?: string; details?: { error?: string } };
async function expo(path: string, body: unknown) {
  const response = await fetch("https://exp.host/--/api/v2/push/" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(expoKey ? { Authorization: "Bearer " + expoKey } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Expo HTTP " + response.status);
  return (await response.json()).data;
}

async function processBatch(jobs: Job[], check: boolean) {
  if (!jobs.length) return;
  const data = check
    ? await expo("getReceipts", { ids: jobs.map((j) => j.ticket) })
    : await expo(
      "send",
      jobs.map((j) => ({
        to: j.token,
        title: j.title,
        body: j.body,
        channelId: "chat",
        sound: "default",
        priority: "high",
        data: { screen: "chat", conversationId: j.room },
      })),
    );
  const results = [];
  for (const [i, job] of jobs.entries()) {
    const receipt: Receipt | undefined = check ? data[job.ticket!] : data[i];
    if (!receipt) continue;
    if (receipt.status === "ok") {
      if (check || receipt.id) {
        results.push({ id: job.id, status: "ok", ticket: receipt.id });
      }
    } else {
      const status = receipt.details?.error || "unknown";
      console.warn("Expo delivery error", status);
      if (status === "DeviceNotRegistered" || status === "MessageTooBig") {
        results.push({ id: job.id, status });
      }
    }
  }
  if (results.length) await rpc("farm_finish", { p_results: results });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply({}, 405);
  try {
    const input = await req.json().catch(() => null);
    if (!input) return reply({}, 400);
    if (input.action === "open") {
      return await openRoom(
        req.headers.get("Authorization") || "",
        input.product,
        input.seller,
      );
    }
    if (
      input.action !== "deliver" || !hook || hook.length < 32 ||
      req.headers.get("x-chat-hook") !== hook
    ) {
      return reply({}, 403);
    }
    const jobs: Job[] = await rpc("farm_claim", {});
    await Promise.all([
      processBatch(jobs.filter((j) => !j.ticket), false),
      processBatch(jobs.filter((j) => j.ticket), true),
    ]);
    return reply({ processed: jobs.length });
  } catch (e) {
    console.error(
      "Chat request failed",
      e instanceof Error &&
        /^(farm_\w+|Expo|Firestore) HTTP \d+$/.test(e.message)
        ? e.message
        : "Unexpected error",
    );
    return reply({ error: "Chat tidak tersedia" }, 502);
  }
});
