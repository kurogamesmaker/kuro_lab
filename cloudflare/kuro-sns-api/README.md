# KURO SNS API Worker

This directory keeps the source module synchronized with the deployed Cloudflare Worker `kuro-sns-api`.

- Entry module: `worker.js`
- Chat and group data binding: `DB_GROUP`
- Direct-message data binding: `DB_DM`
- Social/profile-related data binding: `DB_SOCIAL`
- Realtime delivery: `REALTIME` Durable Object namespace

Keep the existing Cloudflare bindings and secrets configured on the Worker when deploying updates. Secret values are intentionally not stored in this repository. The Worker is deployed in the KURO SNS primary Cloudflare account; the separate gateway Worker is not the application API.

Group member management uses the `group_members` and `group_invites` tables in `DB_GROUP`. The `GET /followed-users` endpoint supplies the complete follow-based candidate list used by group creation and member invitations. Membership changes also notify the affected user's other active sessions.
