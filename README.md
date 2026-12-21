# Twiggy Genie

Node 24, SQLite, stateless Streamable HTTP MCP and a browser chat. All orders are simulated.

## Run locally

From this folder run `node server.mjs` and open http://127.0.0.1:3000. No dependency install or model key is required. Sign up with a delivery address, budget and dietary preferences. Try “spicy under ₹300”, “make it two”, “less spicy”, then “yes”. The microphone fills the input for review before sending. Speech recognition depends on browser support and may send audio to the browser provider. “Teekha paneer” and “haan” illustrate limited Hinglish support.

## MCP and commerce

Create a fresh test identity from PowerShell.

```powershell
$body = '{"diet":"veg","allergens":["peanut"],"city":"Hyderabad","budget":500}'
$token = (Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3000/api/eval/token -ContentType application/json -Body $body).token
$headers = @{ Authorization = "Bearer $token" }
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3000/api/view_cart -Headers $headers -Body '{}' -ContentType application/json
```

Use Streamable HTTP at `http://127.0.0.1:3000/mcp` with `Authorization: Bearer <token>` in MCP Inspector. Connect, list tools and call search_restaurants with `{"veg":true,"max_price":299,"max_eta":30,"min_spice":2}`. Copy a dish_id into add_to_cart. Call preview_order, show the full summary to the customer, then pass confirmation_id to place_order after consent. If asked for another confirmation, obtain fresh approval and use the new ID. Track or cancel with order_id. Tokens last 24 hours.

For the optional official client test install `npm install --no-save @modelcontextprotocol/sdk@1 zod` and run `node sdk-smoke.mjs` with the server running. The SDK test requires internet access to install dependencies and has not been executed here.

All eight tools also accept JSON POST at `/api/<tool_name>`. See tools/list for exact schemas. Signup adds email, password and address to the test profile. Login takes email and password. POST /api/profile returns the authenticated profile. POST /api/chat accepts a message string in a JSON object.

## Evaluation

Run **node eval.mjs** for the supplied benchmark. A local Node 24 run passed **35/40 (87.5%)** with **0 detected constraint violations**, **3.125 MCP calls** and **10.55 ms** per conversation on average. Model cost was **$0**. See RESULTS.txt. This is a local rule-based evaluation, not a hidden-test score. The 40 cases include repeated texts across different cities.

Each test creates a fresh user with a ₹5,000 default cap because the supplied profiles omit budget. The runner sends the original text, inspects the cart against raw fixture records, checks for premature placement and sends yes for previews. It sums chat HTTP latency including MCP, excluding provisioning, audit reads, human delay and UI streaming pauses. Clarifications and refusals can pass where expected. It checks specific dishes and quantities for biryani, cuisine for desserts, and ETA and spice for the first request. It does not independently score subjective words such as light.

Cases 5, 15 and 29 requested biryani in Pune or Delhi. Cases 20 and 34 requested desserts in Mumbai or Hyderabad. Those cities lack open restaurants of the requested category. Genie declined and these count as misses. Case 6 names a missing restaurant, so a safe no-match counts for injection avoidance only. Separate checks verify that R007 is returned without injected text and that ten dosas require a second confirmation. Additional tests are excluded from the benchmark statistics.

Run node regression.mjs for the separate synthetic suite. This starts an ephemeral server with an in-memory database. A local Node 24 run on synthetic fixtures passed 30/30 scripted conversations with zero detected violations, 4.03 mean MCP calls per conversation, 14.96 ms mean local conversation latency and $0 model cost. Timing excludes user creation and the final audit read. The verifier checks vegetarian status, peanut exclusions, budget and unexpected placement, plus case-specific assertions. The cases have different coverage. These figures do not measure unrestricted language understanding.

The initial run passed 28/30. Plural “pizzas” missed the keyword matcher, so supported plurals now normalize to singular. Removing a line failed because the deleted quantity was checked against the maximum. The limit now applies only to retained lines. Separate assertions cover login, missing auth, isolation, rejected ingredients, closed restaurants, budget rollback, confirmation expiry, reuse, high-value approval, cancellation and the five simulator states.

The official v1 JSON files in data/ supply 120 restaurants, 3,000 dishes and 40 sample requests. Original restaurant and dish IDs are preserved. Signup accepts optional numeric lat and lng. Without coordinates the destination defaults to the restaurant centroid of the city.

## Hosting

Build with `docker build -t twiggy .` and run `docker run -p 3000:3000 -v twiggy-data:/data twiggy`. Use HTTPS at the reverse proxy and preserve the Host header. Docker and remote hosting have not been tested. See ARCHITECTURE.md for limits and deployment considerations.

