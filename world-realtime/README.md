# KURO WORLD Realtime

Cloudflare Worker + Durable Object for the shared KURO WORLD room.

## Network architecture

- Browser (PC / mobile) → **Kurogamesmaker / `kuro-world-realtime`**: the only browser-facing communication entry point for world auth, profile lookups, and real-time transport.
- World Worker → **Kurovideomaker / `kuro-sns-api`** (`https://api.kurosns.cc.cd`): server-to-server HTTPS relay for Supabase Auth and the shared `profiles` table.
- Kurovideomaker `kuro-sns-api` → **Supabase**: the production identity and profile-data service.
- Real-time movement and world chat stay in the Kurogamesmaker Durable Object room.

The browser does not call Supabase or the Kurovideomaker API directly. The Supabase SDK's fetch adapter rewrites its requests to `/supabase-proxy` on the World Worker. The World Worker validates the page Origin and a strict path/method allowlist before forwarding the user's Bearer token to the Kurovideomaker API. The Kurovideomaker API validates the same allowed Origin and applies Supabase authentication/RLS.

## Network flow

1. The browser loads the KURO SNS public configuration and creates a Supabase client, but all Supabase SDK HTTP requests use the World Worker's `/supabase-proxy` endpoint.
2. The World Worker relays those requests server-to-server to `https://api.kurosns.cc.cd/api/supabase-proxy`; the user's session token remains in the HTTPS Authorization header and is never placed in a URL.
3. For multiplayer, the browser sends the session access token in the HTTPS body of `POST /ticket`. The Worker validates it through Kurovideomaker's `kuro-sns-api`.
4. The Worker stores a 30-second, single-use ticket in a dedicated Durable Object instance in Kurogamesmaker.
5. The browser connects to `/ws` with the one-use ticket. The room Durable Object consumes it atomically, then accepts the WebSocket connection.
6. Position updates and world chat are relayed by the room Durable Object. No browser-to-Supabase WebSocket connection is used.

## Routes

- `GET /health` — Worker health response.
- `POST /ticket` — validates the signed-in session and issues a short-lived one-use ticket.
- `OPTIONS /supabase-proxy/...` — validates CORS preflight for approved origins and headers.
- `GET|POST|PATCH|PUT|DELETE|HEAD /supabase-proxy/...` — allowlisted Supabase Auth, profile, username-auth, and avatar requests relayed to Kurovideomaker.
- `GET /ws?room=kuro_world&ticket=...` — consumes the ticket and opens the authenticated WebSocket room.

Query strings are redacted in Worker observability. The long-lived access token is not placed in a WebSocket header or URL.

## Deployment

Worker name: `kuro-world-realtime`

Account: **Kurogamesmaker**

Config: `world-realtime/wrangler.jsonc`

The Worker has no cross-account Service Binding. It uses a fixed HTTPS origin for the Kurovideomaker production API. The `WORLD_ROOMS` Durable Object binding reuses the existing SQLite-backed namespace. The reserved internal ticket-store name `__world_auth_tickets__` is not a public room.

## Room behavior

- One Durable Object instance per room name.
- Maximum 100 connected players in the initial room.
- Player position updates are server-throttled to about 10 per second per player.
- Text chat is limited to 120 characters and rate-limited.
- WebSocket Hibernation API is used so idle connections can hibernate.

The 100-player value is a room cap, not a load-test result or capacity guarantee. Run staged concurrency tests before opening access widely.
