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


## Optional Groq search

Use Node 24. Set GENIE_AI=groq and GROQ_API_KEY in the server environment only. GROQ_MODEL defaults to llama-3.3-70b-versatile. Restart the server. No extra packages are necessary. For a local test, keep the default loopback binding. Before enabling this on a public endpoint, add usage limits and restrict access to avoid unbounded provider costs.

In an empty cart try “/ask kuch halka chahiye under 350”. Only text after /ask is sent to Groq. Keep personal information out of that message. The model can suggest search filters or request clarification. It receives no tool results. Verify the filters in the trace and review the results. The next message can be “add 1” to select a dish. Review the preview and say “yes” for checkout. Existing profile rules and additional confirmation still apply. Ordinary messages use the original parser. Model interpretation of extra constraints may be imperfect.

Run node groq-test.mjs for simulated provider and tool responses. The official eval and regression scripts exercise the standard path. Their numbers do not measure the model.

## Competition deployment

Run node check-local.mjs with Node 24. This starts a temporary in-memory service, calls all eight tools over HTTP and exercises the Groq request cap without using a provider key.

For Render use a Docker Web Service on main, Dockerfile in the root, one instance, health check /healthz, HOST=0.0.0.0 and NODE_ENV=production. Let the platform set PORT. For durable SQLite attach a writable persistent disk at /data and use DB=/data/genie.sqlite. Without a disk assume all data disappears on restart. The cloud database starts empty. Use simulated identities only.

Enable optional model search with GENIE_AI=groq and a secret GROQ_API_KEY. Only messages beginning with /ask go to Groq. Use “more” to browse, “add 1” to select or “replace 1” to swap the last cart line. Never paste personal data or secrets into chat. Only profile restrictions are enforced across all clients. Standard evaluation uses the rule-based path and does not measure live inference.

After deployment set BASE_URL to the actual HTTPS service root in your terminal and run node deployment-test.mjs. It provisions two test users and places and cancels a simulated order. Run node sdk-smoke.mjs separately for SDK compatibility. Confirm persistence by signing in with a demo account, adding a dish, restarting the service and signing in again.

The demo limits requests per process per minute: 120 evaluation tokens, 40 signups and 40 logins, 600 authenticated calls per user including internal calls, 12 /ask messages per user and 30 across all users. A 429 response means wait a minute. Quotas reset on restart and do not cap costs. Configure provider usage limits before public access. Expired sessions and orphaned evaluation accounts are removed every minute. Registered accounts persist. A single-process demo does not provide distributed abuse protection.
