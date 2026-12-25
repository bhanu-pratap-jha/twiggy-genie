# Twiggy architecture

One Worker serves static assets and routes authenticated requests to one SQLite-backed Durable Object per account. The official MCP TypeScript SDK handles the remote protocol. The browser uses streaming HTTP and a small local intent classifier. No external model or database credentials are needed to run the demo.

```mermaid
flowchart LR
  Browser -->|POST chat / SSE| Worker
  Inspector -->|Bearer + Streamable HTTP| Worker
  Worker -->|account ID| Account
  subgraph Account[Account Durable Object]
    Genie --> Tools
    MCP --> Tools
    REST --> Tools
    Tools --> Rules
    Rules --> Storage[(SQLite KV)]
    Rules --> Catalog[Seed JSON]
  end
```

## Request and state boundaries

- **src/server.js** routes signup and login by a normalized email-derived object ID. Test and guest accounts get random object IDs. Passwords use a random salt and PBKDF2-SHA256 with 100,000 iterations. Bearer tokens combine the object ID and a random UUID. Only a SHA-256 digest of the secret is stored. Sessions last 30 days, with up to eight per user. Logout revokes the current session.
- Each account stores a profile, sessions, cart lines, order snapshots, temporary choices, conversation constraints and one pending checkout. A synchronous read, validate, mutate and save runs without an await between read and write. Chat saves once per successful turn. A thrown error discards the in-memory changes. The SDK transport is stateless across requests. Account data survives transport disconnects.
- **src/schema.js** defines Zod inputs and outputs for all tools. **src/commerce.js** executes them for MCP, REST and Genie. Genie uses in-process calls to the shared handlers. It does not open an HTTP connection back to itself. Tool traces record the calls and omit credentials and confirmation IDs.
- Only open restaurants in the user's city appear in search. Search returns up to five matching dishes per venue. Use get_menu for the full compatible menu. The seed is_open flag is authoritative. ETA in minutes equals the longest prep time plus great-circle distance at 20 km/h rounded up. Coordinates come from the profile or the city centre. A street address alone is not geocoded. No delivery fee or tax is simulated.
- The lifecycle advances one stage per 30 seconds based on elapsed time. Reads recompute the state, so process restarts need no timers. Cancellation is final and available during PLACED and ACCEPTED. The latest order streams over SSE with reconnects. Historical orders are available in the Orders panel.

## What the agent decides

**src/language.js** indexes catalogue dish names and scores short example phrases using cosine similarity over binary word vectors. Low scores or close ties yield no prediction. **src/agent.js** parses quantities, specific dishes, budgets, ETA, spice and exclusions, then chooses a typed action. Search suggestions can use inferred preferences. An explicit dish takes precedence. General requests get one question, and a quantity change with no cart asks which dish. Unknown numbered venues require clarification. A missing dish may produce an alternative that needs a separate selection. Preference memory replays the latest non-cancelled order through current cart checks.

The agent understands a bounded set of English and romanized Hindi phrases. It has no remote generative model. Unfamiliar wording, negation and multi-dish requests can be misunderstood. The browser uses its speech services for optional dictation and readout. Support depends on the device. All dictated input is editable before sending.

## Why checkout lives in code

1. Requests are scoped to the authenticated account before a tool runs. The profile remains authoritative even if a caller requests a less restrictive menu. Jain requires veg and the Jain flag. Eggetarian excludes nonveg. Known allergen aliases and several obvious ingredient names supplement the dataset. Unknown profile allergens fail closed. Descriptions are removed from the working catalogue before search.
2. The cart stores only dish IDs and quantities. A mutation rechecks each line against trusted catalogue data, enforces one restaurant and invalidates the pending ID. Prices are computed on the server. Saving a profile clears the cart.
3. Preview stores a random, five-minute, single-use ID with the total. Checkout checks the current account, pending ID, expiry and recalculated cart. Above ₹2,000 or the default budget, the first placement attempt rotates the ID and returns another preview. Only the second valid attempt creates an order. A replay sees an empty cart and no pending ID.
4. Genie accepts an affirmative turn only after its own preview in the same session. Other actions invalidate chat consent. A third-party MCP client must actually ask its human before invoking placement. A server can enforce the sequence and token checks, but cannot prove a human saw an external client's screen.

## Walkthrough and limits

Show a spicy vegetarian request under ₹300 with a 30-minute ETA, inspect the trace and change the quantity. Then clear the cart and request 20 dosas. The first yes triggers another check. After placement, watch the status and cancel within a minute.

During testing, a search for dosa could match a dessert because the restaurant name contained Dosa. Genie now uses dish_query, and the integration test checks both the dish name and its ETA. Sample 5 still lacks local paneer biryani in Pune. Genie offers a priced alternative and preserves the original miss in the score.

For production, split large account snapshots into indexed order and session tables, add abuse controls to token issuance and login, harden web session storage beyond localStorage, verify kitchen allergen information and add address geocoding. This simulator cannot establish cross-contact safety. It has no payments or real deliveries.
