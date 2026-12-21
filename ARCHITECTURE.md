# How an order moves through Genie

The browser sends a message to POST /api/chat. A deterministic parser extracts constraints, resolves references against the cart and calls the same authenticated HTTP /mcp tools as a remote assistant. Each response is a stream of newline-delimited JSON events. The page renders tool arguments, results, text and order changes. It polls the commerce endpoint every three seconds during delivery. Reloading loses the visible conversation.

## Decisions and authority

An unrecognized request or a choice between alternatives prompts one question. Concrete requests select the first compatible menu entry in catalogue order. Quantity changes target the last line. A positive response is valid only immediately after a preview or the additional high-value prompt. Any other message clears the pending approval in the chat session.

A client could bypass chat entirely. Consequently the commerce handler owns the checkout capability. It compares an opaque random ID against the current user's saved snapshot of profile, lines, quantities, ETA and prices, and enforces a five-minute deadline. Each edit invalidates the ID. The first placement attempt over ₹2,000 returns an MCP tool error containing a replacement ID. The client must request separate approval. Final placement consumes the ID, empties the cart and writes the order in a single SQLite update. A bearer client is trusted to actually ask a human. An ID proves a preview happened, not human consent.

## Storage and isolation

SQLite users contain a salted scrypt password hash and one JSON aggregate for profile, cart, pending checkout and orders. Sessions map SHA-256 digests of random 256-bit tokens to a user ID and expiry. No tool accepts an owner ID. Tool handlers read, validate and save synchronously in one Node process. Exceptions discard changes to the in-memory copy. Multiple worker processes would require transactions or optimistic concurrency. Simulated status derives from elapsed time in ten-second steps. Cancellation is allowed during PLACED and ACCEPTED.

## Boundaries

Restaurant descriptions never enter tool results or parser input. Names are rendered as text. Allergy protection depends on accurate ingredient labels and supported aliases. Cross-contact is not modeled. Only profile restrictions persist across clients. Natural-language exclusions and budgets are best-effort session filters. The profile budget is a hard cap. The simulator uses great-circle distance from the restaurant to the submitted delivery coordinates and four minutes per km. Without coordinates it uses the mean location of restaurants in that city. It does not geocode addresses or process payments.

For a public service add TLS, request and signup rate limits, session revocation, account recovery, pagination, persistent chat state with expiry, and scheduled cleanup of evaluation accounts. Run a single replica with durable storage. Use a dedicated isolated test environment for the open test-token route.

