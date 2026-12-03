# KURO SNS cloud infrastructure

## Target architecture

- **GitHub Pages** serves the static SNS interface.
- **Cloudflare Workers** provides the API and enforces authorization.
- **Supabase Auth** manages identities, email confirmation and sessions. The Supabase Auth UUID is the canonical user ID.
- **TiDB Cloud** stores profiles and SNS application data. Worker database access uses Cloudflare Hyperdrive.
- **Cloudinary** stores uploaded media. The browser receives a short-lived signed-upload payload from the Worker; the Cloudinary API secret stays server-side.

## Files

- `schema.sql`: core relational tables for users, posts, media, stories, follows, reactions, bookmarks, notifications, direct/group messages and communities.
- `schema-v2.sql`: extensible records, relationship edges, settings, audit log and profile metadata.
- `../worker/src/index.ts`: Cloudflare Worker endpoints.
- `../worker/wrangler.toml.example`: deployment template.
- `../worker/tests/`: Node.js contract and LocalAPI/RemoteAPI method-parity tests.
- `../worker/api-parity.json`: remaining behavior gaps and remote-enable criteria.

## Database setup

1. Create a TiDB Cloud database.
2. Apply `test/infra/schema.sql`.
3. Apply `test/infra/schema-v2.sql`.
4. Create a Cloudflare Hyperdrive configuration for the TiDB MySQL connection.
5. Back up the database before applying future migrations.

## Supabase setup

Create a Supabase project and enable email/password authentication. Configure email confirmation and password policy in the Supabase dashboard.

Worker endpoints:
- `POST /v1/auth/signup` with `{email,password,name,handle}`
- `POST /v1/auth/login` with `{email,password}`
- `POST /v1/auth/logout` with a bearer access token
- `POST /v1/auth/password` with `{old,new}`
- `GET/PATCH /v1/me` with a bearer access token
- `DELETE /v1/me` with `{password}`; requires the service-role secret

Email confirmation may be required before signup returns a session. The frontend displays a confirmation message and expects the user to sign in after verifying the email.

## Cloudinary setup

Configure a Cloudinary product environment. The Worker endpoint `POST /v1/uploads/signature` returns signed upload parameters. The browser uploads the file directly to Cloudinary and uses the returned secure URL in SNS content. Never expose the Cloudinary API secret.

## Worker configuration

Copy `wrangler.toml.example` to `wrangler.toml`, replace the Hyperdrive ID and set these values through Wrangler:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (required for account deletion; store only as a Worker secret)
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`

Do not commit credentials, database connection strings or service-role keys.

## Frontend connection

Set `window.KURO_SNS_API_BASE` to the deployed Worker origin in the hosting configuration for the test page. Configure `CORS_ORIGIN` to include the GitHub Pages origin. The browser must connect over HTTPS.

The frontend still has `REMOTE_API_ENABLED = false`. This is intentional: method names now have RemoteAPI adapters, but method-name parity is not proof of complete behavior parity.

## Current server-side coverage

Implemented Worker foundations include:
- Supabase signup/login/logout, bearer-token validation and password change
- Password-confirmed account deletion with TiDB cleanup (requires service-role secret)
- Profile reads/updates and profile social-link metadata
- Post feed, create/edit/delete, replies, like/repost/bookmark persistence
- Story create/read/delete and 24-hour expiry
- Follow/unfollow, user lookup, relationships and basic discovery
- Notifications read/mark-all-read and hashtag trends
- Communities, member roles, bans, channels and channel messages
- Direct/group conversations, messages, read markers and message reactions
- Owner-scoped generic records, relationship edges and per-user settings
- Signed Cloudinary uploads

## Remaining behavior gaps

See `api-parity.json`. In particular, pinned-post presentation, story/message reaction read models, story-to-DM reply linkage, complete notification generation, realtime event streaming, private-profile approval semantics and Cloudinary media metadata cleanup still need work and service-backed tests. `simulateIncomingFollow` is a local development helper and intentionally returns no remote event.

**Do not enable `REMOTE_API_ENABLED` or deploy as production-ready until the listed gaps are closed and integration tests pass against configured Supabase, TiDB Cloud and Cloudinary services.**

## Data migration principles

- Never silently upload sample/demo LocalStorage data.
- Add an explicit authenticated import/export flow with duplicate detection and rollback.
- Keep LocalAPI available as a local development mode until remote behavior is verified.
- Derive the acting user exclusively from the verified Supabase token; never trust a client-supplied user ID.
- Use parameterized SQL and enforce ownership, visibility, membership and role checks server-side.
