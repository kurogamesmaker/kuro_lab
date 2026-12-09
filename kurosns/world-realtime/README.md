# KURO WORLD Realtime

Cloudflare Worker + SQLite-backed Durable Object for the KURO WORLD room.

## Routes

- `GET /health` — health response.
- `GET /ws?room=kuro_world` — authenticated WebSocket room.

## Authentication

The browser offers the `kuro-world` WebSocket subprotocol and its current KURO SNS access token. The Worker validates that token through the existing KURO SNS Cloudflare gateway's Supabase Auth proxy, then resolves the display name from the signed-in user's `profiles` row. The token is not put in the URL or logged.

## Deployment

Worker name: `kuro-world-realtime`

Account: Kurogamesmaker

The Worker is separate from the existing `kuro-sns-gateway`. It uses the `kurogamesmaker.workers.dev` subdomain and does not change existing SNS API routes.

## Room behavior

- One Durable Object instance per room name.
- Maximum 100 connected players in the initial room.
- Player position updates are server-throttled to about 10 per second per player.
- Text chat is limited to 120 characters and rate-limited.
- WebSocket Hibernation API is used so idle connections can hibernate.

The 100-player value is a room cap, not a load-test result or capacity guarantee. Run staged concurrency tests before opening access widely.
