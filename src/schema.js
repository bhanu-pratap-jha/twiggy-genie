import { z } from "zod";
export const centers = {
  Bengaluru: [12.9716, 77.5946],
  Delhi: [28.6139, 77.209],
  Mumbai: [19.076, 72.8777],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
};
const diet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
const tags = z.array(z.string().min(1).max(40)).max(25);
const price = z.number().int().nonnegative();
export const profile = z
  .object({
    city: z.enum(Object.keys(centers)),
    diet,
    allergens: tags.default([]),
    budget: price.positive().default(500),
    address: z.string().max(200).default("City centre"),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .refine(
    (p) => (p.lat == null) === (p.lng == null),
    "Supply both coordinates",
  );
const venue = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  is_open: z.boolean(),
  lat: z.number(),
  lng: z.number(),
  open_hours: z.string(),
  price_band: price,
});
const dish = z.object({
  id: z.string(),
  name: z.string(),
  restaurant_id: z.string(),
  price,
  veg_type: z.string(),
  allergens: tags,
  spice_level: price,
  jain_friendly: z.boolean(),
  rating: z.number(),
  prep_minutes: price,
  eta_minutes: price,
});
const cart = z.object({
  items: z.array(dish.extend({ quantity: price })),
  total: price,
  eta_minutes: price,
  restaurant: z.string(),
  budget: price,
  over_budget: z.boolean(),
});
const preview = cart.extend({
  confirmation_id: z.string(),
  expires_at: z.number(),
  requires_extra_confirmation: z.boolean(),
});
const order = cart.extend({
  order_id: z.string(),
  status: z.string(),
  created_at: z.number(),
  address: z.string(),
});
const id = z.string().min(1).max(100);
const filters = {
  dish_query: z.string().max(100).optional(),
  query: z.string().max(100).optional(),
  diet: diet.optional(),
  veg: z.boolean().optional(),
  allergens: tags.optional(),
  max_price: price.optional(),
  max_eta: price.optional(),
  min_spice: price.optional(),
  max_spice: price.optional(),
};
export const tools = {
  search_restaurants: [
    "Find open local restaurants and compatible dishes. Prices in INR and ETA in minutes.",
    z.object({
      ...filters,
      cuisine: id.optional(),
      city: id.optional(),
      min_rating: z.number().optional(),
      restaurant_id: id.optional(),
    }),
    z.object({
      restaurants: z.array(
        venue.extend({
          dishes: z.array(dish),
          eta_minutes: price,
          min_price: price,
        }),
      ),
    }),
  ],
  get_menu: [
    "Read compatible dishes at a local restaurant.",
    z.object({ ...filters, restaurant_id: id }),
    z.object({ restaurant: venue, dishes: z.array(dish) }),
  ],
  add_to_cart: [
    "Add, set quantity (zero removes), clear cart or replace a dish atomically. Preview again after edits.",
    z.object({
      dish_id: id.optional(),
      restaurant_id: id.optional(),
      quantity: price.max(99).default(1),
      action: z.enum(["add", "set", "clear", "replace"]).default("add"),
      replace_id: id.optional(),
    }),
    cart,
  ],
  view_cart: ["Read your current cart.", z.object({}), cart],
  preview_order: [
    "Show total and ETA before asking for consent. Valid five minutes.",
    z.object({}),
    preview,
  ],
  place_order: [
    "Only after explicit consent. If a new confirmation_id is returned ask again before retrying.",
    z.object({ confirmation_id: id }),
    cart.extend({
      ...order.partial().shape,
      ...preview.partial().shape,
      ...cart.shape,
    }),
  ],
  track_order: ["Read your order status.", z.object({ order_id: id }), order],
  cancel_order: [
    "Cancel before preparation.",
    z.object({ order_id: id }),
    order,
  ],
};
