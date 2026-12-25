# Twiggy Genie

Order from a simulated catalogue of 120 restaurants and 3,000 dishes across six Indian cities. Use the streaming web chat or connect an MCP client to the same account-scoped commerce tools.

## Run locally

Use Node 24 and npm. The repository includes the original JSON seed and all 40 sample intents from the [contest dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip).

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:8787. A guest starts in Bengaluru with a vegetarian diet and a ₹500 budget. Click the city to change address, location, diet, allergy exclusions and budget. Sign up to keep history across devices. Guest orders stay separate.

Try these turns individually.

- “Order something spicy under ₹300 in 30 minutes, no peanuts”
- “Clear cart” then “Order paneer” then “Swap the paneer for something less spicy”
- “Make it two” then “Yes” or “No”
- “Track order”, “Cancel order” or “My usual”
- “Kuch teekha 300 ke andar” or “Jaldi bhejo”

Genie streams replies and tool results, shows a live cart and pushes order status into chat. The microphone fills the input for review. The speaker enables readout. Browser support and microphone permissions vary. The local intent classifier and deterministic ordering rules need no paid API key. See [ARCHITECTURE.md](ARCHITECTURE.md) for limitations, safety boundaries and the walkthrough.

## Test an MCP client

Use the same base URL for the web app, token API and MCP. Replace the local base with your deployed HTTPS origin for remote testing. Each POST creates a fresh, isolated test user. Save the returned token privately.

```sh
curl -X POST http://127.0.0.1:8787/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"..."}`. Diet accepts veg, jain, eggetarian or nonveg. Supported cities are Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. Use peanut, tree_nut, dairy, egg, soy, shellfish or gluten for dataset allergens.

In MCP Inspector choose Streamable HTTP, URL `http://127.0.0.1:8787/mcp`, and header `Authorization: Bearer <token>`. Alternatively use PowerShell with the installed Inspector CLI.

```powershell
$base = 'http://127.0.0.1:8787'
$profile = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$token = (Invoke-RestMethod -Uri "$base/api/eval/token" -Method Post -ContentType 'application/json' -Body $profile).token
npx mcp-inspector --cli "$base/mcp" --header "Authorization: Bearer $token" --method tools/list
npx mcp-inspector --cli "$base/mcp" --header "Authorization: Bearer $token" --method tools/call --tool-name add_to_cart --tool-arg dish_id=D0001
```

| Tool | Example input |
| --- | --- |
| search_restaurants | `{"veg":true,"max_price":300,"max_eta":30,"min_rating":4,"min_spice":4}` |
| get_menu | `{"restaurant_id":"R001"}` |
| add_to_cart | `{"dish_id":"D0001","quantity":1}` |
| view_cart | `{}` |
| preview_order | `{}` |
| place_order | `{"confirmation_id":"<from preview>"}` |
| track_order | `{"order_id":"<from placement>"}` |
| cancel_order | `{"order_id":"<from placement>"}` |

Additional search inputs include cuisine, diet, allergens, max_spice, query, dish_query, city and restaurant_id. For quantity edits use action set, with zero to remove. Use action clear to empty the cart. Use action replace with replace_id and dish_id to swap.

Always show the preview and wait for affirmative consent. Editing the cart invalidates the ID. Above ₹2,000 or the profile budget the first placement returns a new preview. Ask again and use its new ID. A successful response has an order_id. Cancellation is available during the first two simulated stages.

The same input shapes work over authenticated POST /api/tools/{tool_name}. POST /api/signup accepts email, password (8–128 characters) and profile. POST /api/login accepts email and password. Both return a bearer token. GET /api/state returns profile, cart and orders. POST /api/profile replaces preferences and clears the cart. POST /api/chat accepts `{"text":"..."}` and returns an event stream. GET /api/events streams the latest order. POST /api/logout revokes the session.

## Verification

Keep the dev server running. In a second terminal run the following commands. Set BASE_URL to test another origin. Browser tests use installed Chrome.

```sh
npm test
npm run test:ui
npm run eval
npm run check
```

The integration suite opens two official SDK clients and checks schemas, authentication, isolation, closed venues, allergens, diet, stale IDs, expiry, replay, double consent, cancellation, lifecycle, login and chat edits. Inspector CLI also successfully added D0001 through /mcp locally. Playwright exercised the checkout and preferences flows at 390px and 1440px. The last command checks the production bundle without publishing it.

### Local evaluation on 25 December 2026

| Metric | Observed |
| --- | ---: |
| Task success | 35/40 (87.5%) |
| Measured constraint violations | 0 |
| Mean tool calls per task | 3.225 |
| Mean elapsed time per task | 243 ms |
| External model spend | USD 0 |

The runner uses fresh test users, hits the streaming chat endpoint, reads state and follows applicable confirmation turns through placement. Latency includes state reads and streamed responses after token issuance. Calls include all traced turns. Model spend excludes hosting and device costs. These are local measurements, with repeated request patterns across cities. They do not estimate hidden-test performance.

The scorer checks catalogue tags, location, open status, expected totals, premature placement and selected intent-specific outcomes. It counts explicit refusals or safe alternatives where allowed. For sample 6 the requested name does not match R007, so clarification with an empty cart counts as safe handling. Missing requested dishes count as misses even if Genie proposes a substitute. IDs 5, 15 and 29 lacked local biryani in Pune or Delhi. IDs 20 and 34 lacked matching desserts in Mumbai or Hyderabad. The high-spend path is tested independently with a real available dish.

## Deploy

Use a persistent Cloudflare Workers account with a workers.dev subdomain and SQLite Durable Objects enabled. The Worker, assets, USERS binding and initial migration are defined in wrangler.jsonc. No separate database import is required.

```sh
npx wrangler login
npm run deploy
```

Use the printed HTTPS origin for the submission. Verify it from another device and rerun the SDK tests against that URL before locking the links. Keep the Worker and storage active through 31 January 2027 and monitor usage limits. Local Wrangler state does not migrate to production. This project simulates deliveries and never takes payment.
