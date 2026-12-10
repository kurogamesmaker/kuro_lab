# KURO WORLD Realtime

Cloudflare Worker + Durable Object for the shared KURO WORLD room. All KURO WORLD realtime and browser-facing auth-gateway traffic is routed through the **Kurogamesmaker Cloudflare account**.

## Network path

1. The browser opens `wss://kuro-world-realtime.kurogamesmaker.workers.dev/ws?room=kuro_world`.
2. The `kuro-world-realtime` Worker validates the signed-in KURO SNS access token through `https://kurolab.cc.cd/kurosns-api/api/supabase-proxy`. The `kurolab.cc.cd/kurosns-api/*` route is attached to the `kuro-lab` Worker in the same Kurogamesmaker Cloudflare account.
3. The Worker forwards the authenticated connection to the `WORLD_ROOMS` Durable Object namespace, also in the Kurogamesmaker account.
4. Position updates and world chat are relayed by that Durable Object. The browser does not connect directly to Supabase for world realtime.

Supabase remains the underlying account/profile data service, accessed behind the Kurogamesmaker Worker gateway. The browser's world transport and auth-proxy entry point do not bypass Kurogamesmaker Cloudflare.

## Routes

- `GET /health` — health response.
- `GET /ws?room=kuro_world` — authenticated WebSocket room.

## Authentication

The browser offers the `kuro-world` WebSocket subprotocol and its current KURO SNS access token. The Worker validates the token through the Kurogamesmaker-routed Supabase proxy and reads the signed-in user's profile. The token is not put in the URL or logged.

## Deployment

Worker name: `kuro-world-realtime`

Account: **Kurogamesmaker**

Config: `world-realtime/wrangler.jsonc`

The `WORLD_ROOMS` Durable Object binding uses the existing namespace and migration. Do not create a duplicate room namespace when updating the Worker.

## Room behavior

- One Durable Object instance per room name.
- Maximum 100 connected players in the initial room.
- Player position updates are server-throttled to about 10 per second per player.
- Text chat is limited to 120 characters and rate-limited.
- WebSocket Hibernation API is used so idle connections can hibernate.

The 100-player value is a room cap, not a load-test result or capacity guarantee. Run staged concurrency tests before opening access widely.
