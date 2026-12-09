# KURO WORLD Colyseus server

Standalone Node.js server for the KURO WORLD real-time room.

## Requirements

- Node.js 20+
- A reachable HTTPS Colyseus endpoint in production (WebSocket upgrade enabled)
- Supabase project URL and anon key configured as server environment variables

## Run locally

```sh
npm install
SUPABASE_URL="https://YOUR_PROJECT.supabase.co" SUPABASE_ANON_KEY="YOUR_SUPABASE_ANON_KEY" npm run dev
```

The server listens on port 2567. Health check: `http://localhost:2567/health`.

## Production environment

Set these server-side environment variables:

- `PORT` (optional; defaults to 2567)
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

Do not commit credentials or Supabase service-role keys. The server validates the KURO SNS access token against Supabase Auth before admitting a client.

Deploy this folder to a Node.js hosting service that supports persistent WebSocket connections. The static KURO SNS site and existing Cloudflare/Supabase services remain separate. After deployment, set `colyseusEndpoint` in `world-config.js` to the server's HTTPS origin.

The room accepts up to 100 clients per instance. Capacity and latency must be load-tested on the selected host before public launch; this setting is not a guarantee that a given host can sustain 100 users.
