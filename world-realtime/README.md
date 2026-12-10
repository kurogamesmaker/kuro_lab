# KURO WORLD Realtime

Cloudflare Worker + Durable Object for the shared KURO WORLD room. All KURO WORLD realtime and browser-facing auth-gateway traffic is routed through the **Kurogamesmaker Cloudflare account**.

## Network path

1. The browser requests a short-lived, one-use WebSocket ticket from `kuro-world-realtime`. The KURO SNS access token is sent only in the HTTPS request body, not in a URL or WebSocket header.
2. The `kuro-world-realtime` Worker calls the `kuro-lab` Worker directly through the `KURO_LAB_GATEWAY` Service Binding. The request keeps the approved `https://kurolab.cc.cd` Origin and uses the `/kurosns-api/api/supabase-proxy` route internally; it does not traverse the public `kurolab.cc.cd` hostname or rely on a public workers.dev endpoint.
3. The `kuro-world-realtime` Worker stores a 30-second, single-use ticket in a dedicated Durable Object instance in the Kurogamesmaker account.
4. The browser connects to the same Worker with the one-use ticket. The room Durable Object consumes it atomically, then accepts the WebSocket connection.
5. Position updates and world chat are relayed by the room Durable Object. The browser does not connect directly to Supabase for world realtime.

Supabase remains the underlying account/profile data service. Browser world transport enters the Kurogamesmaker Cloudflare account, and server-side auth/profile requests stay inside the same account through a Worker Service Binding before the Kuro Lab Worker reaches Supabase.

## Routes

- `GET /health` — health response.
- `POST /ticket` — validates the signed-in session and issues a short-lived one-use ticket.
- `GET /ws?room=kuro_world&ticket=...` — consumes the ticket and opens the authenticated WebSocket room.

Query strings are redacted in Worker observability. The long-lived access token is not put in WebSocket headers or URLs.

## Deployment

Worker name: `kuro-world-realtime`

Account: **Kurogamesmaker**

Config: `world-realtime/wrangler.jsonc`

The `WORLD_ROOMS` Durable Object binding reuses the existing namespace and SQLite-backed class. The reserved internal ticket-store name `__world_auth_tickets__` is not a public room.

## Room behavior

- One Durable Object instance per room name.
- Maximum 100 connected players in the initial room.
- Player position updates are server-throttled to about 10 per second per player.
- Text chat is limited to 120 characters and rate-limited.
- WebSocket Hibernation API is used so idle connections can hibernate.

The 100-player value is a room cap, not a load-test result or capacity guarantee. Run staged concurrency tests before opening access widely.
