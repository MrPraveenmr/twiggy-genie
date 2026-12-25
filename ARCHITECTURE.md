# Twiggy Genie architecture

[Quick start and MCP examples](README.md) · [Test results](RESULTS.txt)

Genie runs as one Node.js process. A browser conversation and an external MCP client reach the same commerce functions. A client can skip the conversation entirely, so the commerce layer owns the rules that determine whether an order can be placed.

## Request paths

```mermaid
flowchart TD
    Web["Browser · index.html"] -->|POST /api/chat| Agent["Chat controller · agent.mjs"]
    Agent -->|Optional /ask text| Model["Groq · groq.mjs"]
    Model -->|Proposed search filters| Agent
    Agent -->|Loopback HTTP| MCP["POST /mcp · server.mjs"]
    Client["External MCP client"] -->|Bearer token| MCP
    MCP --> Run["Commerce rules · commerce.mjs"]
    Web -->|Cart and tracking reads| API["POST /api/tool_name"]
    API --> Run
    Run --> Catalog["Catalogue · catalog.mjs"]
    Run --> Store["SQLite · users and sessions"]
```

[server.mjs](server.mjs) serves [index.html](index.html), checks authentication and routes requests. Each commerce tool also has a JSON POST route at `/api/<tool_name>`. Both entry points use the same execution wrapper to load a user, run the operation, validate successful output and save changes.

| Interface | Behaviour |
| --- | --- |
| `POST /api/signup` | Email, password of at least eight characters, city, address, diet, allergens, budget and optional numeric latitude/longitude as `lat` and `lng` |
| `POST /api/login` | Email and password produce a new bearer token |
| `POST /api/eval/token` | Creates a new disposable profile without login credentials |
| `POST /api/profile` | Returns the authenticated profile |
| `POST /api/chat` | Accepts `{"message":"…"}`. Streams newline-delimited JSON with tool summaries, text chunks and order events |
| `POST /mcp` | Stateless Streamable HTTP with JSON-RPC initialization, ping, tool discovery and calls |
| `GET /healthz` | Probes the users table. Does not contact Groq or verify model availability. |

The MCP endpoint accepts bearer credentials issued by this service. Tool results include text and structured data on success. Tool-level errors use `isError` and a JSON text payload. An HTTP 200 alone does not establish a successful order.

## How Genie decides what to do

[agent.mjs](agent.mjs) keeps a conversation per token in memory. It reads the current cart through MCP. A message such as “make it two” needs an existing line. With no line, Genie asks which dish the user means. An explicit order can add a compatible item and produce a preview. A browsing request returns options for selection.

For `/ask`, [groq.mjs](groq.mjs) sends the request text plus instructions and tool schemas to Groq. It does not attach the session token, stored profile, order history or restaurant descriptions. A user can still include private information in the text. The model can propose a search or ask for clarification. Code validates the proposed search, interprets explicit constraints and retrieves real dishes through MCP. The model receives no checkout tool or authority to place an order.

The application ranks eligible results, favours the current restaurant and groups dish variants by base name. “More” excludes names already shown. “Cheaper” and “faster” refine the previous search. A swap can replace the last line, but the resulting cart must still contain a single restaurant. Search preferences are conversational context. The saved profile is enforced across clients.

## Why checkout uses a confirmation ID

```mermaid
sequenceDiagram
    participant U as User
    participant C as Genie or MCP client
    participant S as Commerce service
    C->>S: preview_order
    S-->>C: Items, total, address, ETA, expiring ID
    C-->>U: Show summary and ask for approval
    U->>C: Yes
    C->>S: place_order with ID
    alt Total above ₹2,000
        S-->>C: Additional approval required, replacement ID
        C-->>U: Ask again
        U->>C: Yes
        C->>S: place_order with replacement ID
    end
    S-->>C: Order ID and PLACED
    C-->>U: Show receipt
```

1. A preview records a random UUID, five-minute expiry and serialized snapshot of the cart and profile in the authenticated user’s record. A new preview supersedes the previous one.
2. Successful edits invalidate the ID. Placement rebuilds the cart from the catalogue, checks the owner’s saved ID and expiry, and compares snapshots. A missing, altered, expired or replayed ID fails.
3. Above ₹2,000 the first valid call rotates the ID and records that another approval is due. The original expiry remains in force. The client must display the second prompt.
4. A successful placement stores an order snapshot, consumes the ID and clears the cart in the same user-record update.

The chat controller only accepts an affirmative response immediately after its own approval prompt. An intervening question clears that pending chat action. An external client must collect consent itself. An ID proves the server created a preview, but cannot prove a person saw it or clicked approval.

## Catalogue and order rules

[catalog.mjs](catalog.mjs) joins [restaurants](data/restaurants.json) and [dishes](data/dishes.json) by the supplied restaurant IDs. It selects fields explicitly. Descriptions containing instructions never reach search results or the model. The browser renders message content as text.

- **Availability.** The simulator uses the supplied `is_open` flag and the profile city. It does not infer opening status from the current clock.
- **Diet.** Vegetarian profiles permit vegetarian dishes. Jain profiles additionally require the Jain flag. Eggetarian profiles permit vegetarian and egg dishes. Non-vegetarian profiles permit all supported diet types. Allergen exclusions remain active for every diet.
- **Allergens.** The service compares catalogue labels with normalized profile entries and supported aliases. It cannot determine cross-contact or compensate for missing labels.
- **Cost.** The hard budget applies to the sum of price times quantity. The simulator has no payment, delivery fee or tax calculation. Each line supports up to 50 units.
- **ETA.** Distance is the great-circle distance from the restaurant to supplied coordinates or the mean restaurant location in the city. Text addresses are not geocoded. Dish ETA equals prep minutes plus the ceiling of four minutes per kilometre. A restaurant shows the quickest matching ETA and a cart shows the slowest line ETA.

### Simulated lifecycle

| Elapsed since placement | Status | Cancellation |
| --- | --- | --- |
| 0 to under 10 seconds | PLACED | Allowed |
| 10 to under 20 seconds | ACCEPTED | Allowed |
| 20 to under 30 seconds | PREPARING | Closed |
| 30 to under 40 seconds | OUT_FOR_DELIVERY | Closed |
| 40 seconds onward | DELIVERED | Closed |

The simulator derives status from elapsed time on read. A successful cancellation remains CANCELLED. The browser polls roughly every three seconds. This accelerated clock is independent of the quoted delivery ETA. Chat responses stream separately.

## State and operating limits

SQLite stores a user row with salted scrypt credentials for registered users and a JSON aggregate containing the profile, cart, pending confirmation and orders. Session rows map SHA-256 digests of random bearer tokens to a user ID and expiry. Tool arguments cannot select a different owner. The web app keeps its token in browser session storage.

The synchronous read, validate and write sequence assumes one Node process. A failed operation discards its modified in-memory copy. Chat rejects overlapping turns for the same user. Running multiple replicas would require shared conversation state and transactional writes or version checks to prevent conflicting cart updates.

Each minute, the process prunes expired sessions, stale conversation entries, old rate counters and disposable users with no sessions. Registered accounts persist as long as the SQLite file survives. Restarting the process drops pending chat context even with durable storage.

| Request category | Per-minute limit |
| --- | ---: |
| Evaluation tokens, service-wide | 120 |
| Signups and logins, each service-wide | 40 |
| Authenticated requests per user, including loopback calls | 600 |
| Groq searches per user | 12 |
| Groq searches across the service | 30 |

Counters reset on restart. They do not enforce a spending ceiling. Keep provider quotas in place and isolate the public test-token route from any environment with real payments or customer records. The free hosted demo is disposable. For a durable deployment, use persistent storage, add session revocation and account recovery, and monitor authentication failures and provider usage.
