# Twiggy Genie

Order a simulated meal from chat or an MCP client. Both use the same eight tools to search **120 restaurants and 3,000 dishes across six Indian cities**, build a cart and request approval before checkout.

[Open Genie](https://twiggy-genie-oyro.onrender.com/) · [Check service health](https://twiggy-genie-oyro.onrender.com/healthz) · [Architecture](ARCHITECTURE.md) · [Evaluation output](RESULTS.txt)

> **Demo only.** No payment or real delivery takes place. Use fictional account details and a test address. The free Render instance can take about a minute to wake up. Its SQLite records can disappear when the service sleeps, restarts or redeploys.

## Try a complete order

Create an account in the [web app](https://twiggy-genie-oyro.onrender.com/) with Bengaluru, vegetarian, peanut allergy and a ₹500 budget. Leave the coordinates empty to use the city default.

| Send this message | What to check |
| --- | --- |
| `Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian` | Expand the search trace. Compare the dish, total and ETA with the request. |
| `What is in my cart?` | The cart stays intact. Asking a question clears the pending chat approval. |
| `Preview` | Review the items, total, delivery estimate and address. |
| `Yes` | Genie places the simulated order. For totals over ₹2,000 it asks again. |
| `Track my order` | The simulator advances one stage every ten seconds. |

For a second demo, start with an empty cart and try `/ask Bhai kuch spicy khana hai 300 ke andar`. Groq interprets the search. Genie shows actual catalogue matches. Try `more`, then `add 1` to preview the first option. Ordinary chat uses local rules. Only `/ask` requests use the external model. Avoid personal details in those requests.

The catalogue covers Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and Pune. Cuisine availability varies by city. Voice input and read-aloud depend on browser support. Speech recognition may use the browser vendor’s service.

## Connect an MCP client

| Setting | Public demo |
| --- | --- |
| Transport | Streamable HTTP, stateless JSON responses |
| Server URL | `https://twiggy-genie-oyro.onrender.com/mcp` |
| Test identity | `POST https://twiggy-genie-oyro.onrender.com/api/eval/token` |
| Authentication | `Authorization: Bearer <token>` |
| Health check | `GET /healthz` |

### 1. Create a disposable user

Run in PowerShell. For a local server, change `$base` to `http://127.0.0.1:3000`. Do not include a trailing slash.

```powershell
$base = "https://twiggy-genie-oyro.onrender.com"
Invoke-RestMethod -Method Get -Uri "$base/healthz"
$profile = @{
    diet = "veg"
    allergens = @("peanut")
    city = "Bengaluru"
    budget = 500
} | ConvertTo-Json
$token = (Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType "application/json" -Body $profile).token
$headers = @{ Authorization = "Bearer $token" }
Invoke-RestMethod -Method Post -Uri "$base/api/view_cart" -Headers $headers -ContentType "application/json" -Body '{}'
```

The token endpoint returns `{"token":"..."}`. Each call creates a fresh identity. Keep the same token throughout an order. Tokens expire after 24 hours or earlier if demo storage resets. Supported diets are `veg`, `jain`, `eggetarian` and `nonveg`. The budget is a positive integer in rupees.

### 2. Discover and call the tools

In MCP Inspector or another client that accepts custom headers, choose Streamable HTTP, enter the server URL and set the Authorization header to `Bearer ` followed by the private value of `$token`. Connect and select **List Tools**. The server publishes input and output schemas through `tools/list`. This demo uses bearer tokens and does not implement OAuth discovery.

For a quick protocol check from the same PowerShell session after connecting through a client, or to test the stateless endpoint directly, send this request.

```powershell
$mcpHeaders = $headers.Clone()
$mcpHeaders["Accept"] = "application/json, text/event-stream"
$request = @{
    jsonrpc = "2.0"
    id = 1
    method = "tools/call"
    params = @{
        name = "search_restaurants"
        arguments = @{ veg = $true; max_price = 299; max_eta = 30; min_spice = 4 }
    }
} | ConvertTo-Json -Depth 6
$result = Invoke-RestMethod -Method Post -Uri "$base/mcp" -Headers $mcpHeaders -ContentType "application/json" -Body $request
$result.result.structuredContent.restaurants | Select-Object -First 3
```

| Tool | Example arguments | Result or action |
| --- | --- | --- |
| `search_restaurants` | `{"cuisine":"South Indian","max_eta":30,"min_rating":4}` | Open local restaurants with matching dishes |
| `get_menu` | `{"restaurant_id":"R001","max_price":299}` | Eligible dishes with price, allergens and ETA |
| `add_to_cart` | `{"dish_id":"<dish_id>","quantity":1}` | Updated cart. Use an ID from the search results. |
| `view_cart` | `{}` | Current items, total and ETA |
| `preview_order` | `{}` | Address, summary, expiry and confirmation ID |
| `place_order` | `{"confirmation_id":"<confirmation_id>"}` | Order ID and status, or a request for another approval |
| `track_order` | `{"order_id":"<order_id>"}` | Current order status |
| `cancel_order` | `{"order_id":"<order_id>"}` | Cancels during PLACED or ACCEPTED |

Prices and ETA filters are inclusive. Use 299 for “under ₹300”. Quantity increments by default. Use `set: true` for an absolute quantity, zero to remove a line or `replace_dish_id` to swap one. A cart belongs to one restaurant.

**Checkout rule for external clients.** Show the preview and wait for explicit approval. The ID expires after five minutes. A cart edit or new preview invalidates it. Above ₹2,000 the first placement returns `isError: true` with a replacement ID in the JSON text of `content[0]`. Ask again before submitting that ID. Never retry placement automatically.

## Run locally

Use Node.js 24 with built-in SQLite. The server and standard tests need no package install or API key.

```sh
git clone https://github.com/MrPraveenmr/twiggy-genie.git
cd twiggy-genie
node server.mjs
```

Open [localhost](http://127.0.0.1:3000/). Run tests in another terminal from the repository root. For Docker, build and run with a named volume.

```sh
docker build -t twiggy-genie .
docker run --rm -p 127.0.0.1:3000:3000 -v twiggy-data:/data twiggy-genie
```

### Optional Groq search

Stop the existing server. In PowerShell, enter the key at the hidden prompt and run the server in the same session.

```powershell
$env:GENIE_AI = "groq"
$env:GROQ_MODEL = "openai/gpt-oss-20b"
$key = Read-Host "Groq API key" -AsSecureString
$env:GROQ_API_KEY = [System.Net.NetworkCredential]::new("", $key).Password
node server.mjs
```

Set the model explicitly. The code’s older fallback model returned HTTP 404 during deployment testing. Store credentials in the hosting provider’s secret settings and keep them out of Git.

## Reproduce the evaluation

| Command | Coverage |
| --- | --- |
| `node eval.mjs` | All 40 supplied intents, actual local HTTP chat and MCP requests, in-memory SQLite |
| `node regression.mjs` | 30 synthetic conversations plus isolation, expiry, replay, closure and lifecycle checks |
| `node groq-test.mjs` | Mock model output validation and checkout sequencing |
| `node conversation-test.mjs` | Mock Groq responses with the real catalogue, cart edits and follow-ups |
| `node check-local.mjs` | Temporary server, all eight tools and the Groq request limit |

### Results on the supplied dataset

| Task success | Detected violations | Mean tool calls | Mean local latency | Model cost |
| --- | --- | --- | --- | --- |
| 35/40 (87.5%) | 0 | 3.125 | 6.50 ms | US$0 |

[Full run](RESULTS.txt) · [Inputs and expectations](data/intents.json) · [Scoring code](eval.mjs)

Measured with Node.js 24.24.0 on revision `eee710a`. The runner gives each profile a ₹5,000 ceiling because the supplied profiles omit budgets. It checks the resulting cart against the source records, checks for premature placement and sends approval for previews. Expected clarifications and safe refusals can pass. Timing sums chat requests per conversation and excludes account creation, audit reads, artificial streaming delays and user think time. No case uses `/ask`, so these figures do not measure live Groq quality, cost or hosted latency.

**Five misses.** Cases 5, 15 and 29 asked for biryani in Pune or Delhi. Cases 20 and 34 asked for desserts in Mumbai or Hyderabad. No open local restaurant in those categories matched. Genie declined and the runner counted each as a miss. Case 6 names a missing restaurant, so a separate assertion checks that R007 is returned without its injected instruction. Another check exercises double approval with ten dosas. These extra checks are outside the 40-case score.

A regression worth reproducing is `two pizzas`. The first parser missed plural dish names. Normalizing supported plurals fixed the synthetic case. The suite also checks that removing the last item leaves a valid empty cart.

### Verify a running deployment

```powershell
$env:BASE_URL = "https://twiggy-genie-oyro.onrender.com"
node deployment-test.mjs
npm install --no-save --package-lock=false @modelcontextprotocol/sdk@1 zod
node sdk-smoke.mjs
```

The first script creates two disposable users, exercises all eight tools and cancels one simulated order. The optional SDK check creates another identity, connects, lists tools and reads an empty cart. The remote scripts use `BASE_URL`. The five local scripts above start their own tests.

## Deployment notes

Run one Docker web service from the repository root. Use `HOST=0.0.0.0`, the host-assigned `PORT`, `NODE_ENV=production` and health path `/healthz`. The free demo uses `DB=/tmp/genie.sqlite`. For persistence, mount writable storage and set `DB=/data/genie.sqlite`. The [architecture guide](ARCHITECTURE.md) explains the single-process assumption and limits.

| Symptom | Check |
| --- | --- |
| 405 in the browser | Use GET on exactly `/healthz`. API and MCP calls require POST. Avoid double slashes. |
| 401 after the demo wakes | Create a fresh test identity. A storage reset invalidates previous tokens. |
| Groq 404 or 429 | Check the configured model and account access, or wait for the quota to reset. |
| No matching dish | Check the city, saved profile, open restaurants and search filters. |
