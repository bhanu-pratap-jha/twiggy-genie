import { predict, dishName } from "./language.js";
import { venues } from "./commerce.js";
const words = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  ek: 1,
  do: 2,
  teen: 3,
};
function describe(c) {
  return (
    c.items.map((d) => d.quantity + " × " + d.name).join(", ") +
    " from " +
    c.restaurant +
    " · ₹" +
    c.total +
    " · " +
    c.eta_minutes +
    " min"
  );
}
export function respond(s, text, call) {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .replace(/\b(biryani|dosa|idli|paratha|salad|roll|brownie)s\b/g, "$1");
  const reply = (message, kind = "info", choices = []) => ({
    message,
    kind,
    choices,
  });
  function confirm(c, again = false) {
    s.approval = c.confirmation_id;
    return reply(
      (again ? "One more check. " : "") +
        describe(c) +
        (c.over_budget
          ? " — above your ₹" + c.budget + " budget."
          : c.total > 2000
            ? " — above ₹2,000."
            : ".") +
        " " +
        (again ? "Confirm this higher spend?" : "Place this order?"),
      "confirm",
      ["Yes", "No"],
    );
  }
  const intent = predict(t);
  const approval = s.approval;
  s.approval = null;
  if (/^(yes|yes please|confirm|haan|han|place it|go ahead)$/.test(t)) {
    if (!approval || approval !== s.pending?.confirmation_id)
      return reply("Please review your cart before confirming.", "clarify", [
        "Preview order",
      ]);
    let o = call("place_order", { confirmation_id: approval });
    return o.order_id
      ? reply(
          "Order placed! " + describe(o) + ". I’ll keep you updated.",
          "placed",
          ["Track order", "Cancel order"],
        )
      : confirm(o, true);
  }
  if (/^(no|nope|nahi|stop|cancel)$/.test(t)) {
    s.options = null;
    s.pending = null;
    return reply("Nothing placed. Your cart is still here.");
  }
  if (/track|order status|where.*order|cancel.*order/.test(t)) {
    let last = s.orders[0];
    if (!last) return reply("You have no orders yet.");
    let o = call(t.includes("cancel") ? "cancel_order" : "track_order", {
      order_id: last.order_id,
    });
    return reply(o.restaurant + " · " + o.status.replaceAll("_", " "));
  }
  let cart = call("view_cart", {}),
    last = cart.items.at(-1);
  if (/^add .*\bd\d{4}$/.test(t)) {
    let id = t.slice(-5).toUpperCase();
    let option = s.options?.find((d) => d.id === id);
    if (!option)
      return reply("Please search again for current options.", "clarify");
    call("add_to_cart", { dish_id: id, quantity: option.quantity });
    s.constraints = option.constraints;
    s.options = null;
    return confirm(call("preview_order", {}));
  }
  s.options = null;
  const preview = () => confirm(call("preview_order", {}));
  if (/^(preview|checkout|place order|order now|review)/.test(t))
    return last ? preview() : reply("What would you like to add?", "clarify");
  if (/clear|empty.*cart/.test(t)) {
    call("add_to_cart", { action: "clear" });
    s.constraints = {};
    return reply("Your cart is empty.");
  }
  if (/^(view|show).*cart/.test(t))
    return reply(last ? describe(cart) : "Your cart is empty.");
  if (/usual|repeat|same as last/.test(t)) {
    let prior = s.orders.find((o) => o.status !== "CANCELLED");
    if (!prior || last)
      return reply(
        last
          ? "Clear your cart before repeating an order?"
          : "What should we try for your first order?",
        "clarify",
      );
    for (let d of prior.items)
      call("add_to_cart", { dish_id: d.id, quantity: d.quantity });
    return preview();
  }
  let amount = t.match(
    /(?:make (?:it|that)|for|order|get me|^)\s*(\d+|one|two|three|four|five|ek|do|teen)\b(?!\s*min)/,
  )?.[1];
  if (!amount)
    amount = t.match(
      /\b(\d+|two|three|four|five|ek|do|teen)\s+(?=portions?|plates?|dosas?|paneer|chicken|idli|biryani|masala|egg|veg\b)/,
    )?.[1];
  let quantity = words[amount] || Number(amount) || 1;
  const selected = cart.items.filter((d) =>
    t
      .split(/\W+/)
      .some((w) => w.length > 3 && d.name.toLowerCase().includes(w)),
  );
  if (selected.length === 1) last = selected[0];
  if (
    /make (it|that)|^remove|^delete|^double|^do kar/.test(t) &&
    !/spicy|mild/.test(t)
  ) {
    if (!last || (cart.items.length > 1 && selected.length !== 1))
      return reply("Which dish should I change?", "clarify");
    quantity = /remove|delete/.test(t)
      ? 0
      : /double/.test(t)
        ? last.quantity * 2
        : /do kar/.test(t)
          ? 2
          : amount
            ? quantity
            : null;
    if (
      s.constraints?.limit != null &&
      cart.total + (quantity - last.quantity) * last.price > s.constraints.limit
    )
      return reply(
        "That change would exceed your ₹" +
          s.constraints.limit +
          " limit. What budget should I use?",
        "clarify",
      );
    if (quantity == null)
      return reply("How many portions would you like?", "clarify");
    call("add_to_cart", { dish_id: last.id, action: "set", quantity });
    return quantity ? preview() : reply("Removed " + last.name + ".");
  }
  const swap = /swap|replace|less spicy|milder|instead/.test(t);
  if (swap && (!last || (cart.items.length > 1 && selected.length !== 1)))
    return reply("Which dish should I replace?", "clarify");
  let f = { ...(last ? s.constraints : {}) },
    limit = Number(
      t
        .replace(/\d+\s*min\w*/g, "")
        .match(
          /(?:under|below|within|budget|up to|max|₹|rs\.?)\s*₹?\s*(\d+)/,
        )?.[1] || t.match(/(\d+)\s*(?:ke andar|se kam)/)?.[1],
    );
  if (Number.isFinite(limit)) f.limit = limit;
  const minutes = t.match(/(\d+)\s*(?:min|minute)/)?.[1];
  if (minutes) f.max_eta = Number(minutes);
  if (/jain/.test(t)) f.diet = "jain";
  else if (/\bveg(etarian)?\b/.test(t) && !/non.?veg/.test(t)) f.diet = "veg";
  f.allergens = [
    ...new Set([
      ...(f.allergens || []),
      ...[
        "peanut",
        "tree_nut",
        "dairy",
        "gluten",
        "soy",
        "shellfish",
        "egg",
        "milk",
        "nut",
      ].filter((x) =>
        new RegExp(
          "(?:no |without |allergic to |avoid )" +
            x +
            "s?\\b|" +
            x +
            "[ -]free|" +
            x +
            " nahi",
        ).test(t),
      ),
    ]),
  ];
  let target = swap ? t.split(/ for | with | instead of /)[1] || "" : t;
  const venue = venues.find((r) =>
    (" " + t.replace(/[,!?]/g, " ") + " ").includes(
      " " + r.name.toLowerCase() + " ",
    ),
  );
  if (!venue && /\bfrom [a-z][a-z ]* \d+\b/.test(t) && !t.includes("under"))
    return reply(
      "I can’t find that restaurant in " +
        s.profile.city +
        ". Which other restaurant should I try?",
      "clarify",
    );
  if (venue) target = target.replace(venue.name.toLowerCase(), "");
  target = target.replace(
    /(?:no |without |allergic to |avoid )(egg|peanut|milk|dairy|nuts?)s?\b/g,
    "",
  );
  let query =
    dishName(target) ||
    target.match(
      /\b(chicken biryani|paneer biryani|egg fried rice|prawn curry|masala dosa|butter chicken|paneer butter masala|pav bhaji|vada pav|pani puri|gulab jamun|fried rice|dal makhani|biryani|dosa|idli|paneer|chicken|prawn|mutton|egg|rice|noodles|salad|chaat|paratha|fish|brownie|sambar|thali|khichdi|manchurian|tikka|chole|rasmalai|upma|dabeli|kathi roll)\b/,
    )?.[1];
  if (/pizza|burger|sushi|pasta|vegan/.test(t))
    return reply(
      "I can’t verify a match for that request. What other food would you like?",
      "unavailable",
    );
  let cuisine = target.match(
    /south indian|north indian|chinese|street food|healthy|seafood|dessert/,
  )?.[0];
  if (/sweet|meetha/.test(t) || intent === "sweet") cuisine = "dessert";
  if (intent === "healthy") cuisine = "healthy";
  if (/surprise|suggest something/.test(t) && !query && !cuisine) {
    const hour = new Date(Date.now() + 19800000).getUTCHours();
    cuisine =
      hour < 11
        ? "south indian"
        : hour >= 16 && hour < 19
          ? "street food"
          : undefined;
    if (
      cuisine &&
      !venues.some(
        (r) =>
          r.city === s.profile.city &&
          r.is_open &&
          r.cuisine.toLowerCase() === cuisine,
      )
    )
      cuisine = undefined;
  }
  let spice = /less spicy|mild|kam teekha|not spicy/.test(t)
    ? { max_spice: swap ? last.spice_level - 1 : 2 }
    : /spicy|teekha|tikha/.test(t)
      ? { min_spice: 4 }
      : {};
  if (intent === "hot" && !Object.keys(spice).length) spice.min_spice = 4;
  if (intent === "gentle") spice = { max_spice: 2 };
  if (
    !intent &&
    !query &&
    !cuisine &&
    !venue &&
    !swap &&
    !limit &&
    !minutes &&
    !Object.keys(spice).length &&
    !/jain|lunch|dinner|breakfast|snack|surprise|recommend|vegetarian|kuch|hungry/.test(
      t,
    )
  )
    return reply("What are you in the mood for?", "clarify", [
      "Something spicy",
      "Something mild",
      "Dessert",
    ]);
  if (swap) quantity = last.quantity;
  let remaining =
    (f.limit ?? s.profile.budget) -
    cart.total +
    (swap ? last.price * last.quantity : 0);
  let args = {
    dish_query: query,
    cuisine,
    diet: f.diet,
    allergens: f.allergens,
    max_eta: f.max_eta,
    restaurant_id:
      venue?.id ||
      (last && (!swap || cart.items.length > 1)
        ? last.restaurant_id
        : undefined),
    ...spice,
  };
  if (f.limit != null || quantity === 1)
    args.max_price = Math.max(0, Math.floor(remaining / quantity));
  let matches = call("search_restaurants", args)
    .restaurants.flatMap((r) => r.dishes)
    .filter((d) => !swap || d.id !== last.id);
  if (!matches.length && quantity > 1 && query && !swap) {
    let suggestions = call("search_restaurants", {
      ...args,
      dish_query: undefined,
    }).restaurants.flatMap((r) => r.dishes);
    let similar = suggestions.filter((d) =>
      query.split(" ").some((word) => d.name.toLowerCase().includes(word)),
    );
    let alt = (similar.length ? similar : suggestions).sort(
      (a, b) => a.price - b.price,
    )[0];
    if (alt) {
      s.options = [{ id: alt.id, quantity, constraints: f }];
      return reply(
        "No compatible " +
          query +
          " here. " +
          quantity +
          " × " +
          alt.name +
          " would cost ₹" +
          quantity * alt.price +
          ". " +
          (alt.price * quantity > 2000
            ? "This exceeds ₹2,000 and requires two confirmations. "
            : "") +
          "Would you like to add this alternative?",
        "alternative",
        ["Add " + alt.name + " " + alt.id, "No"],
      );
    }
  }
  if (!matches.length)
    return reply(
      "No compatible " +
        (query || cuisine || "dish") +
        " matches in " +
        s.profile.city +
        " with these filters. " +
        (quantity > 1
          ? "Orders above ₹2,000 need an extra confirmation. "
          : "") +
        "Would you like a different dish?",
      "unavailable",
      ["Something mild", "Surprise me"],
    );
  if (intent === "browse" || /^(show|list|find|suggest)\b/.test(t)) {
    const picks = [...new Map(matches.map((d) => [d.name, d])).values()].slice(
      0,
      3,
    );
    s.options = picks.map((d) => ({ id: d.id, quantity, constraints: f }));
    return reply(
      picks
        .map((d) => d.name + " · ₹" + d.price + " · " + d.eta_minutes + " min")
        .join("\n") + "\nWhich would you like?",
      "clarify",
      picks.map((d) => "Add " + d.name + " " + d.id),
    );
  }

  let d = matches.sort((a, b) =>
    intent === "cheap"
      ? a.price - b.price
      : /light/.test(t)
        ? a.spice_level - b.spice_level
        : /quick|fast/.test(t) || intent === "fast"
          ? a.eta_minutes - b.eta_minutes
          : b.rating - a.rating || a.price - b.price,
  )[0];
  call("add_to_cart", {
    dish_id: d.id,
    action: swap ? "replace" : "add",
    replace_id: swap ? last.id : undefined,
    quantity,
  });
  s.constraints = f;
  return preview();
}
