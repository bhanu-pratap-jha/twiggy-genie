import { tools, centers } from "./schema.js";
import restaurants from "../twiggy_genie_v1/restaurants.json" with { type: "json" };
import dishes from "../twiggy_genie_v1/dishes.json" with { type: "json" };
export const venues = restaurants.map(({ description, ...r }) => r);
const food = new Map(dishes.map((d) => [d.id, d]));
const restaurant = (id) => venues.find((r) => r.id === id);
function check(condition, message) {
  if (!condition) throw Error(message);
}
function normalize(a) {
  let k = a.toLowerCase().trim().replace(/[ -]/g, "_").replace(/s$/, "");
  return (
    {
      milk: "dairy",
      lactose: "dairy",
      soya: "soy",
      groundnut: "peanut",
      wheat: "gluten",
      cashew: "tree_nut",
      almond: "tree_nut",
      prawn: "shellfish",
    }[k] || k
  );
}
export function safe(d, p) {
  if (p.diet === "jain" && !d.jain_friendly) return false;
  if (
    (p.diet !== "nonveg" && d.veg_type === "nonveg") ||
    (["veg", "jain"].includes(p.diet) && d.veg_type === "egg")
  )
    return false;
  const risks = new Set(d.allergens);
  for (const [pattern, risk] of [
    [/paneer|butter|rasmalai|custard|makhani|gulab jamun/i, "dairy"],
    [/egg/i, "egg"],
    [/peanut/i, "peanut"],
    [/prawn|crab/i, "shellfish"],
    [/fish/i, "fish"],
  ])
    if (pattern.test(d.name)) risks.add(risk);
  if (d.veg_type === "egg") risks.add("egg");
  return !p.allergens
    .map(normalize)
    .some(
      (a) =>
        risks.has(a) ||
        (a === "nut" && (risks.has("peanut") || risks.has("tree_nut"))) ||
        ![
          "peanut",
          "dairy",
          "tree_nut",
          "gluten",
          "soy",
          "egg",
          "shellfish",
          "fish",
          "nut",
        ].includes(a),
    );
}
function travel(r, p) {
  const [lat, lng] = p.lat == null ? centers[p.city] : [p.lat, p.lng],
    rad = Math.PI / 180;
  let h =
    Math.sin(((lat - r.lat) * rad) / 2) ** 2 +
    Math.cos(lat * rad) *
      Math.cos(r.lat * rad) *
      Math.sin(((lng - r.lng) * rad) / 2) ** 2;
  return Math.ceil(12742 * Math.asin(Math.sqrt(Math.min(1, h))) * 3);
}
const states = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];
export function status(o, now = Date.now()) {
  return o.status === "CANCELLED"
    ? o.status
    : states[Math.min(4, Math.floor((now - o.created_at) / 30000))];
}
export function execute(s, name, input, now = Date.now()) {
  check(Object.hasOwn(tools, name), "Unknown tool");
  const a = tools[name][1].strict().parse(input),
    p = s.profile;
  function menu(r) {
    return dishes
      .filter(
        (d) =>
          d.restaurant_id === r.id &&
          safe(d, p) &&
          safe(d, { diet: a.diet || "nonveg", allergens: a.allergens || [] }) &&
          (!a.veg || d.veg_type === "veg") &&
          d.price <= (a.max_price ?? Infinity) &&
          d.spice_level >= (a.min_spice ?? 0) &&
          d.spice_level <= (a.max_spice ?? 5) &&
          (!a.dish_query ||
            d.name.toLowerCase().includes(a.dish_query.toLowerCase())) &&
          (!a.query ||
            [r.name, r.cuisine, d.name]
              .join(" ")
              .toLowerCase()
              .includes(a.query.toLowerCase())),
      )
      .map((d) => ({ ...d, eta_minutes: d.prep_minutes + travel(r, p) }))
      .filter((d) => d.eta_minutes <= (a.max_eta ?? Infinity))
      .sort((x, y) => y.rating - x.rating || x.price - y.price);
  }
  if (name === "search_restaurants") {
    let results = [];
    for (let r of venues.filter(
      (r) =>
        r.city === p.city &&
        (!a.city || r.city === a.city) &&
        r.is_open &&
        (!a.restaurant_id || a.restaurant_id === r.id) &&
        r.rating >= (a.min_rating ?? 0) &&
        r.cuisine.toLowerCase().includes(a.cuisine?.toLowerCase() || ""),
    )) {
      let list = menu(r);
      if (list.length)
        results.push({
          ...r,
          dishes: list.slice(0, 5),
          eta_minutes: Math.min(...list.map((x) => x.eta_minutes)),
          min_price: Math.min(...list.map((x) => x.price)),
        });
    }
    return { restaurants: results.sort((x, y) => y.rating - x.rating) };
  }
  if (name === "get_menu") {
    let r = restaurant(a.restaurant_id);
    check(r && r.city === p.city, "Restaurant unavailable in your city");
    return { restaurant: r, dishes: menu(r) };
  }
  function summarize(lines) {
    let r,
      items = lines.map(({ dish_id, quantity }) => {
        const d = food.get(dish_id);
        check(
          d && safe(d, p),
          "Dish unavailable or conflicts with diet or allergies",
        );
        check(
          !r || r.id === d.restaurant_id,
          "Choose one restaurant per order. Clear your cart first.",
        );
        r = restaurant(d.restaurant_id);
        check(
          r.is_open && r.city === p.city,
          "Restaurant closed or outside delivery area",
        );
        check(quantity > 0 && quantity <= 99, "Quantity must be 1–99");
        return { ...d, quantity, eta_minutes: d.prep_minutes + travel(r, p) };
      });
    let total = items.reduce((n, d) => n + d.price * d.quantity, 0);
    return {
      items,
      total,
      restaurant: r?.name || "",
      eta_minutes: Math.max(0, ...items.map((x) => x.eta_minutes)),
      budget: p.budget,
      over_budget: total > p.budget,
    };
  }
  if (name === "add_to_cart") {
    let lines = structuredClone(s.lines);
    if (a.action === "clear") lines = [];
    else {
      check(
        food.has(a.dish_id) &&
          (!a.restaurant_id ||
            food.get(a.dish_id).restaurant_id === a.restaurant_id),
        "Check dish and restaurant IDs",
      );
      if (a.action === "replace") {
        check(
          lines.some((x) => x.dish_id === a.replace_id),
          "Missing item to replace",
        );
        lines = lines.filter((x) => x.dish_id !== a.replace_id);
      }
      let item = lines.find((x) => x.dish_id === a.dish_id);
      if (!a.quantity)
        check(
          a.action === "set" && item,
          "Set an existing item to zero to remove",
        );
      if (item)
        item.quantity =
          a.action === "set" ? a.quantity : item.quantity + a.quantity;
      else lines.push({ dish_id: a.dish_id, quantity: a.quantity });
      lines = lines.filter((x) => x.quantity);
    }
    let result = summarize(lines);
    s.lines = lines;
    s.pending = null;
    return result;
  }
  if (name === "view_cart") return summarize(s.lines);
  function issue(second = false) {
    let c = summarize(s.lines);
    check(c.total, "Your cart is empty");
    s.pending = {
      confirmation_id: crypto.randomUUID(),
      expires_at: now + 300000,
      second,
      total: c.total,
    };
    return {
      ...c,
      confirmation_id: s.pending.confirmation_id,
      expires_at: s.pending.expires_at,
      requires_extra_confirmation: !second && (c.total > 2000 || c.over_budget),
    };
  }
  if (name === "preview_order") return issue();
  if (name === "place_order") {
    let q = s.pending,
      c = summarize(s.lines);
    check(
      q &&
        q.confirmation_id === a.confirmation_id &&
        now < q.expires_at &&
        c.total === q.total,
      "Invalid or expired confirmation. Preview again.",
    );
    if ((c.total > 2000 || c.over_budget) && !q.second) return issue(true);
    let o = {
      ...c,
      order_id: crypto.randomUUID(),
      created_at: now,
      status: "PLACED",
      address: p.address,
    };
    s.orders.unshift(o);
    s.lines = [];
    s.pending = null;
    return o;
  }
  let o = s.orders.find((x) => x.order_id === a.order_id);
  check(o, "Order not found");
  if (name === "cancel_order") {
    check(
      ["PLACED", "ACCEPTED"].includes(status(o, now)),
      "Cancellation window has closed",
    );
    o.status = "CANCELLED";
  }
  return { ...o, status: status(o, now) };
}
