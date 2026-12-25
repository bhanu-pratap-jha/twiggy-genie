import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { api, base } from "./client.mjs";
import { execute, status, venues } from "./src/commerce.js";
import dishes from "./twiggy_genie_v1/dishes.json" with { type: "json" };
let p = { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 };
const clients = [];
async function connect(profile) {
  let { token } = await api("eval/token", profile);
  let c = new Client({ name: "twiggy-test", version: "1" });
  clients.push(c);
  await c.connect(
    new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + token } },
    }),
  );
  let { tools } = await c.listTools();
  assert.equal(tools.length, 8);
  assert.ok(tools.every((t) => t.outputSchema));
  return async (name, args = {}, fail = false) => {
    let x = await c.callTool({ name, arguments: args });
    assert.equal(
      !!x.isError,
      fail,
      name + " " + x.content[0].text.slice(0, 100),
    );
    return x.structuredContent;
  };
}
assert.equal((await fetch(base + "/mcp")).status, 401);
let a = await connect(p),
  b = await connect(p);
let r = await a("search_restaurants", {
  max_price: 300,
  max_eta: 30,
  min_spice: 4,
});
assert.ok(r.restaurants.length && !JSON.stringify(r).includes("description"));
assert.ok(
  (await a("get_menu", { restaurant_id: "R001" })).dishes.some(
    (d) => d.id === "D0001",
  ),
);
for (let bad of [
  (d) => d.veg_type === "nonveg",
  (d) => d.allergens.includes("peanut") && d.veg_type === "veg",
  (d) =>
    !venues.find((r) => r.id === d.restaurant_id).is_open &&
    d.veg_type === "veg",
]) {
  let d = dishes.find(
    (d) =>
      venues.some((r) => r.id === d.restaurant_id && r.city === p.city) &&
      bad(d),
  );
  await a("add_to_cart", { dish_id: d.id }, true);
}
await a("add_to_cart", { dish_id: "D0001" });
assert.equal((await b("view_cart")).total, 0);
let q = await a("preview_order"),
  id = { confirmation_id: q.confirmation_id };
await b("place_order", id, true);
await a("place_order", {}, true);
await a("add_to_cart", { dish_id: "D0001", quantity: 6 });
await a("place_order", id, true);
q = await a("preview_order");
assert(q.requires_extra_confirmation);
let next = await a("place_order", { confirmation_id: q.confirmation_id });
assert(!next.order_id && next.confirmation_id !== q.confirmation_id);
let final = { confirmation_id: next.confirmation_id };
let o = await a("place_order", final);
await a("place_order", final, true);
await b("track_order", { order_id: o.order_id }, true);
assert.equal(
  (await a("track_order", { order_id: o.order_id })).status,
  "PLACED",
);
assert.equal(
  (await a("cancel_order", { order_id: o.order_id })).status,
  "CANCELLED",
);
let s = { profile: p, lines: [{ dish_id: "D0001", quantity: 1 }], orders: [] };
q = execute(s, "preview_order", {}, 1);
assert.throws(() =>
  execute(s, "place_order", { confirmation_id: q.confirmation_id }, 300001),
);
assert.deepEqual(
  [0, 1, 2, 3, 4].map((i) => status(o, o.created_at + i * 30000)),
  ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"],
);
let credentials = {
  email: crypto.randomUUID() + "@example.com",
  password: crypto.randomUUID(),
  profile: p,
};
await api("signup", credentials);
let { token } = await api("login", credentials);
const say = async (text) => (await api("chat", { text }, token)).at(-1).done;
assert.equal(
  (await say("order spicy food under 300 in 30 minutes")).kind,
  "confirm",
);
assert.equal((await say("make it two")).kind, "clarify");
await say("Clear cart");
assert.equal((await say("I want a dosa within 30 minutes")).kind, "confirm");
let meal = (await api("state", null, token)).cart.items[0];
assert.match(meal.name, /dosa/i);
assert(meal.eta_minutes <= 30);
assert.equal((await say("make it two")).kind, "confirm");
assert.equal((await say("no")).kind, "info");
assert.notEqual((await say("yes")).kind, "placed");
await say("clear cart");
await say("order paneer");
let spice = (await api("state", null, token)).cart.items[0].spice_level;
assert.equal(
  (await say("swap the paneer for something less spicy")).kind,
  "confirm",
);
assert((await api("state", null, token)).cart.items[0].spice_level < spice);
await say("clear cart");
assert.equal((await say("order 20 dosas")).kind, "confirm");
assert((await api("state", null, token)).cart.total > 2000);
assert.equal((await say("yes")).kind, "confirm");
assert.equal((await api("state", null, token)).orders.length, 0);
assert.equal((await say("yes")).kind, "placed");
assert.equal((await api("state", null, token)).orders.length, 1);
await api("logout", {}, token);
await assert.rejects(api("state", null, token));
await Promise.all(clients.map((c) => c.close()));
console.log(
  "Passed SDK, isolation, guardrail, lifecycle, auth and chat checks",
);
