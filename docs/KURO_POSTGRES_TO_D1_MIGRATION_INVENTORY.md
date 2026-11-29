# KURO PostgreSQL to D1 migration inventory

**Catalog snapshot:** 2026-11-28  
**Production source of truth:** Supabase PostgreSQL  
**Staging target:** Cloudflare D1 `kuro-migration-copy`

This document records database catalog metadata, not application rows. Counts and object definitions are a point-in-time snapshot; refresh them before any production cutover decision.

## Catalog summary

| Object | PostgreSQL source |
|---|---:|
| Public base tables | 89 |
| Base-table columns | 642 |
| Tables with RLS enabled | 89 |
| Tables with at least one policy | 41 |
| RLS policies | 136 |
| — permissive | 99 |
| — restrictive | 37 |
| — SELECT / INSERT / UPDATE / DELETE / ALL | 42 / 30 / 13 / 14 / 37 |
| Views | 1 |
| Public routines | 92 |
| — SECURITY DEFINER | 72 |
| — PL/pgSQL / SQL | 86 / 6 |
| User-defined triggers | 119 |
| Distinct trigger functions | 29 |
| Indexes | 257 |
| Foreign-key constraints | 150 |
| Primary-key constraints / columns | 89 / 117 |
| Unique constraints | 17 |
| Check constraints | 197 |

RLS is enabled on all 89 tables, but catalog inspection found policies on 41 of them. The remaining 48 RLS-protected tables do not have a policy listed in `pg_policies`; do not assume they are accessible. Their current access behavior must be checked against the actual database role and service call path.

## D1 staging checkpoint

The base-table structure audit found 89 tables, 642 columns, and 117 primary-key columns, matching PostgreSQL counts. The following source view has been ported to the D1 staging copy:

- `kuro_public_game_rewards`: 8 columns; 5 rows at source comparison time; the D1 view returned 8 columns and 5 rows.
- D1 level thresholds: 10 rows, matching the source snapshot.
- Two read-only Worker calculation routines have been ported to an admin-only parity preview: `kuro_level_xp_required` and `kuro_level_for_xp`. Ten XP test cases matched the results obtained from PostgreSQL at snapshot time.
- No production endpoint reads from the staged view or the level-preview helper.

D1 still requires feature-level work for foreign keys, trigger behaviors, RLS policy replacements, SQL routines, UNIQUE/CHECK semantics, and query-specific index design. The previous D1 catalog audit found 82 indexes, zero foreign keys, and zero triggers. The migrated view is the only view currently in the D1 copy.

## Trigger function inventory

| Trigger function | Trigger count | Affected table(s) |
|---|---:|---|
| `capture_user_last_activity_from_usage_event` | 1 | usage_events |
| `enforce_immutable_kuro_id` | 1 | profiles |
| `enforce_temporary_account_suspension` | 41 | 41 user/game/social tables |
| `kuro_accumulate_win_score_insert` | 1 | game_scores |
| `kuro_accumulate_win_score_update` | 1 | game_scores |
| `kuro_coin_award_from_verified_game_event` | 1 | kuro_coin_verified_game_events |
| `kuro_coin_award_from_verified_tictactoe` | 1 | game_tictactoe_verified_events |
| `kuro_coin_award_from_verified_werewolf_score` | 1 | game_scores |
| `kuro_coin_award_from_win_event` | 1 | kuro_game_win_events |
| `kuro_coin_notify_reward` | 1 | kuro_coin_ledger |
| `kuro_coin_reward_from_sevens_result` | 1 | game_sevens_results |
| `kuro_enforce_account_suspension_write` | 50 | 25 social/admin/profile tables |
| `kuro_level_coin_reward_on_change` | 1 | kuro_level_users |
| `kuro_mark_verified_session_recovery_recorded` | 2 | game_verification_sessions |
| `kuro_notify_chat_message` | 1 | chat_messages |
| `kuro_notify_level_up` | 1 | kuro_level_users |
| `kuro_notify_post_like` | 1 | post_likes |
| `kuro_notify_post_reply` | 1 | post_replies |
| `kuro_sync_game_score_to_user_records` | 1 | game_scores |
| `kuro_sync_number_session_to_user_records` | 1 | game_verification_sessions |
| `kuro_sync_sevens_result_to_user_records` | 1 | game_sevens_results |
| `kuro_sync_tictactoe_event_to_user_records` | 1 | game_tictactoe_verified_events |
| `kuro_sync_werewolf_score_to_user_records` | 1 | game_scores |
| `kuro_sync_win_event_to_user_records` | 1 | kuro_game_win_events |
| `notify_portal_request_reply` | 1 | portal_requests |
| `sync_profile_username_alias` | 1 | profiles |
| `touch_account_suspension_appeal_activity` | 1 | account_suspension_appeal_messages |
| `werewolf_clear_chat_on_gameover` | 1 | werewolf_rooms |
| `werewolf_guard_room_update` | 1 | werewolf_rooms |

The two high-fan-out suspension guards account for 91 of the 119 trigger instances. They must be preserved before any write routing for the affected tables is switched.

## High-risk SECURITY DEFINER routine groups

### Game operations
- Daifugo: `kuro_daifugo_game_action`, `kuro_daifugo_game_start`, `kuro_daifugo_game_state`, and the matchmaking/ready routines.
- Sevens: `kuro_sevens_game_action`, `kuro_sevens_game_start`, `kuro_sevens_game_state`, `kuro_sevens_game_sync`, matchmaking, and room-vote routines.
- UNON: `kuro_unon_matchmaking_join/status/ack/cancel/try_match`.
- Werewolf: `kuro_werewolf_action`, `kuro_werewolf_join`, `kuro_werewolf_state`, `kuro_werewolf_sync_room`.
- Shared online-room join/leave and verified score submission routines.

### Economy and records
- KC award issuance, admin adjustments, and aggregate reporting.
- Verified game and win event reward triggers.
- XP/level adjustment, award, and recalculation.
- Score-to-user-record synchronization and notification side effects.

### Store and entitlements
- `kuro_store_purchase_item`, `kuro_store_discard_inventory_item`, studio membership/sales operations, and public cosmetics projection.
- Free-item claim and equipped-item operations also require explicit identity and ownership review.

### Account, security, and moderation
- New-user setup, IP-ban administration/check, username auth rate limiting, account suspension, and storage ownership lookup.

### SNS, chat, and notifications
- Chat/post notification functions, reply creation, and portal-request notifications.

## Migration requirements per routine

For each routine, record:
1. Public/Worker caller and exact input contract.
2. Identity source: user ID must come from a verified session, not an untrusted request body.
3. Authorization rule and the source RLS policy or admin gate it replaces.
4. Transaction boundary and every table written.
5. Idempotency behavior for retries and duplicate submissions.
6. Trigger side effects that must remain atomic.
7. Error mapping and audit-event behavior.
8. Positive, negative-authorization, concurrency, and rollback tests.

Do not port `SECURITY DEFINER` routines as ordinary SQL without preserving their access boundary. Do not split balances, game outcomes, rewards, or notification side effects across independently committed writes.

## Recommended order

1. Read-only views/projections and deterministic utilities with result-parity tests.
2. Low-risk public read endpoints with explicit visibility rules.
3. One write feature at a time, including its trigger effects, constraints, RLS replacement, transaction boundary, and idempotency.
4. Functional, negative-authorization, concurrency, and rollback tests in staging.
5. Only after a feature passes all checks, consider a guarded production traffic switch.

**Status at the original inventory snapshot (historical):** staging-only; subsequent feature-specific production cutovers are recorded in the dated checkpoints below.


## Fresh live catalog and Cloudflare authority audit — 2026-11-29

The 2026-11-28 catalog above is a historical snapshot. A fresh read-only query of the live Supabase `public` schema on 2026-11-29 returned:

| Object | Live count |
|---|---:|
| Public base tables | 93 |
| Public routines (functions/procedures) | 101 |
| User-defined public triggers | 190 |
| Public RLS policies | 136 |
| Public views | 1 |

These counts are inventory totals, **not** a list of items that should all be ported verbatim. Some behaviors have already moved to Workers or D1, some remain intentionally on Supabase Auth/Storage, and some routines are legacy or feature-specific. Every remaining routine, trigger and policy must be mapped to its active caller and side effects before it is replaced.

### Current verified Cloudflare migration state

- The six product D1 databases (Admin, Game Data, Game Online, Backend, SNS and Store) are deployed alongside the app-data mirror and the isolated migration-copy database.
- The dedicated `kuro-data-sync` Worker is deployed with a one-minute Cron schedule. The live Supabase outbox had 0 pending events at the audit checkpoint.
- The production economy authority marker remains `d1_write_authority=1`. KC, XP/level and Store inventory/equipment/transaction writes must remain D1-authoritative; never re-enable their legacy Supabase write triggers as an informal rollback.
- SNS post/like/reply writes, direct/group chat data, push subscription handling, cloud saves, shared world blocks and generic online-room records already have D1-side authoritative handlers or client routing.
- Daifugo, UNON and Seven matchmaking reservations are D1-backed. Since the later 2026-11-29 cutovers, Daifugo, Seven and Werewolf online room/game state and game actions are D1-authoritative. UNON retains its existing native/Durable Objects gameplay path.
- Direct/group chat now has explicit outbox replay protection: all nine chat tables are D1-authoritative and legacy Supabase outbox changes are acknowledged without being applied to D1.

### Supabase Edge Function inventory

The live project reported 14 ACTIVE Edge Functions. Twelve have matching source directories in this repository. The other two were inspected directly in the live project and are inactive compatibility behavior rather than business logic requiring a port:

- `kurogames-matchmaking`: returns HTTP 410 and explains that the former universal matchmaking service has ended.
- `kuro-avatar-transfer-once`: returns HTTP 404.

Do not treat those two stubs as unfinished migration work. The remaining active functions with real behavior still need a per-function decision: migrate the application logic to Workers, retain a thin compatibility wrapper where useful, or keep the function on Supabase when it depends on Auth/Storage-specific capabilities.


### Edge Function caller and authority audit — 2026-11-29

A live Supabase project inspection found 14 ACTIVE functions. The status below distinguishes a true application dependency from a compatibility endpoint; it does not imply that all listed functions should be deleted.

| Edge Function | Current responsibility | Decision |
|---|---|---|
| send-chat-push | Legacy Supabase delivery implementation retained for rollback; current SNS clients send directly through the Cloudflare Worker/D1 Web Push sender | No new migration needed; retire only after a real-device delivery check and rollback window |
| username-auth | Username-to-account lookup/rate-limit bridge and Supabase Auth session issuance | Keep; Auth remains on Supabase |
| kuro-security-gate | Compatibility wrapper around the D1 Security Gate; current Worker and Shop Studio paths call the D1 handler directly | No active Shop Studio caller remains in the current source; retain only as a rollback/old-client bridge until external callers are ruled out |
| delete-account | Supabase Auth account deletion and Supabase Storage object cleanup, plus D1 cleanup | Keep; Auth and Storage intentionally remain on Supabase |
| admin-console | Store item management and home-banner CRUD now route to D1; Auth Admin actions and portal-announcement compatibility writes remain on Supabase | Partial migration; retain for Auth Admin and notification-reader compatibility |
| kurogames-activity | New game presence and shared account activity are Worker/D1-first; summary/heartbeat and track-last-activity actions remain only for legacy clients | Keep temporarily as a legacy-client bridge; no new launcher/activity-page dependency |
| change-password | Changes the Supabase Auth password | Keep; Auth remains on Supabase |
| kurogames-online | Compatibility/game-specific actions and verified result recording; generic rooms and multiple game engines already use D1 | Partial migration; retain for native/legacy paths and verified-result compatibility |
| kurogames-store | Store catalog and purchase/inventory operations use D1; Shop Studio and Admin item operations route to D1; membership writes retain a Postgres Storage-RLS shadow row | Keep as a compatibility/Auth wrapper while older store clients and Storage RLS use it |
| kuro-public-coin-balance | Compatibility fallback that forwards to the Cloudflare D1 public-player summary | Keep temporarily while its existing client fallback paths remain |
| pro-access | Retired endpoint returning HTTP 410 | No port; removed from the main Worker's relay allowlist |
| kurogames-secret | Retired endpoint returning HTTP 410 | No port; removed from the main Worker's relay allowlist |
| kurogames-matchmaking | Retired universal matchmaking endpoint returning HTTP 410 | No port; no active source caller found |
| kuro-avatar-transfer-once | Retired endpoint returning HTTP 404 | No port; no active source caller found |

The two functions without source directories in this repository are kurogames-matchmaking and kuro-avatar-transfer-once; the live deployments were inspected and are retirement stubs, not missing application logic.

#### Security-gate call-path cutover

- The main Cloudflare Worker previously called the Supabase kuro-security-gate Edge Function from its relay protection, migration diagnostics and D1 economy authorization paths.
- Those Worker-owned call sites now invoke the already-existing handleKuroD1SecurityGate handler in-process, with the original verified Cloudflare client request headers and the same D1 binding. This removes unnecessary Worker → Supabase Edge Function → Worker round trips without changing the access decision logic.
- Shop Studio now calls the authenticated Cloudflare D1 Store API directly for dashboard, draft, item and member operations. The legacy `kurogames-store` Edge Function forwards the same actions to D1 for older clients and writes a narrow Postgres membership shadow solely for existing Supabase Storage RLS policies.
- The Worker relay no longer exposes the retired Pro-access and Secret endpoints. The deployed Supabase stubs are left intact so old direct URLs continue to return their retirement responses.

This is a targeted dependency reduction, not a blanket Edge Function shutdown. Auth, Storage, push delivery, mixed admin operations and specialized game compatibility still have explicit Supabase dependencies.

### Remaining work — ordered by dependency

1. Build the per-feature caller/authority matrix for the remaining active Edge Functions, routines, triggers and RLS policies. Record which are still used, which are already represented in Workers, and which are legacy.
2. Complete one feature group at a time: D1 schema/constraints, Worker identity verification, authorization, transaction boundaries, trigger side effects, idempotency and negative/concurrency tests must all be covered before changing its writer.
3. Move remaining read surfaces to D1 only where row visibility and fallback behavior are proven equivalent.
4. Plan Auth separately. Supabase Auth currently validates identities and sessions; active tokens/password hashes must not be copied into D1 as part of a database-table migration.
5. Keep Storage binaries in Supabase for this phase, as chosen for the hybrid architecture. GitHub remains the source for game code and static assets.
6. Keep a staged rollback path per feature. Do not perform a single global Supabase shutdown while any application path still depends on Supabase Auth, Storage, Realtime or unported server operations.

The verified chat outbox protection and successful `kuro-data-sync` deployment were applied on 2026-11-29. This is a per-feature migration checkpoint, **not** a claim that the entire Supabase backend has been replaced.


### Game activity migration checkpoint — 2026-11-29

- `game_activity_presence` heartbeats and public summary are now D1-first through `kuro-game-activity-d1.js` and `/api/kuro-d1/game-activity`.
- The PC launcher and `/games/activity/` page no longer invoke the `kurogames-activity` summary/heartbeat action directly.
- GAME ONLINE D1 is authoritative for presence. The mirror Worker acknowledges legacy outbox rows for this table without reapplying them.
- Authentication remains Supabase Auth; temporary-suspension checks use the ADMIN D1 mirror. Only the shared account-level `user_last_activity` write remains as a narrow authenticated Edge Function bridge because portal `usage_events` also updates that cross-service timeline.
- A dedicated D1 expiry index was applied. Automated aggregation and Worker-routing tests run before each main Worker deployment. An external HTTP smoke request is intentionally not used because Cloudflare Bot Challenge blocks GitHub Actions requests to the public route.


### Generic game-room D1 routing checkpoint — 2026-11-29

- `game-studio/kurog-online.js` now sends generic `room_*` and shared-world `world_*` operations directly to `/api/kuro-d1/online-room`.
- The Worker validates the Supabase Auth token, suspension state in ADMIN D1, published-game state in GAME DATA D1, multiplayer feature state in GAME ONLINE D1, and room membership/host privileges before D1 writes.
- `useLegacy: true` is the only compatibility fallback signal. The SDK calls the existing `kurogames-online` Edge Function only for legacy rooms or specialized native-game paths.
- At this checkpoint, UNON, Werewolf, Daifugo and Seven specialized game-state/rule engines were not yet migrated as part of the generic-room change. Later 2026-11-29 checkpoints below record the Daifugo, Seven and Werewolf cutovers.
- At the checkpoint, D1 contained 9 `game_online_settings` rows and 24 profile rows; room/member/message tables contained 0 rows. Supabase also contained 0 active waiting/playing rooms and 0 member/message rows, so no running room was migrated or interrupted.
- CI ran 13 tests successfully: 7 game activity tests and 6 SDK D1-routing tests. Cloudflare Worker deployment succeeded.
- This removes the Supabase Edge Function from the normal D1-backed generic room path; the Edge Function remains as a deliberate rollback/legacy compatibility path.


### 七並べランキング読み取りD1移行チェックポイント — 2026-11-29

- `sevens_leaderboard` はCloudflare GAME DATA D1の `kuro_game_user_stats` と `profiles` から先に読み取る。
- 旧Supabaseクエリと同じ `mode='online' AND wins>0`・勝利数降順・更新時刻昇順・最大100件の条件を専用Worker投影に実装した。
- 本番の読み取り専用比較では、SupabaseとD1の上位3件（勝利数5、1、1）とプロフィール名・順序が一致した。
- D1読み取りが失敗した場合のSupabase互換フォールバックを残した。書き込み元・対局状態・Ready/Start・勝敗判定は今回変更していない。


### 七並べの対局状態・カード操作D1移行チェックポイント — 2026-11-29

- GAME ONLINE D1の `game_sevens_private_sessions` と `game_sevens_room_votes` を権威データへ切替。ルーム/参加者/イベントもD1に直接書き込み、D1 outbox replayの対象外にした。
- 七並べのマッチング成立後のD1ルーム生成、Ready/Start、対局開始、手札分離、カード・パス判定、4回目のパス失格、順位・レーティング差分、退出者の失格処理をCloudflare Workerへ移行。
- 結果の勝敗・KC報酬トリガーはSupabase `game_sevens_results` への冪等INSERTで維持。認証・公開状態・利用停止・multiplayer権限はWorker側でも検証する。
- これは七並べのオンライン対局処理の切替であり、他の専用ゲームの状態処理は対象外。Supabase Authと結果トリガーは継続利用する。

### Daifugo & Werewolf online game D1 migration checkpoint — 2026-11-29

- Daifugo `2eb37847-1b7e-43e4-ad98-901d5b830ac4`: added `kuro-daifugo-game-d1.js` and switched D1 room, Ready, hands, card actions, legal-move validation and completion routing. Matchmaking room materialization now happens in D1; the legacy PostgreSQL room-creation RPC is no longer used on the normal path.
- Werewolf `903a4c45-37bb-4a4b-a259-a5a8245de998`: added `kuro-werewolf-game-d1.js` and switched lobby, player synchronization, role assignment, all game phases/actions and personalized state reads to D1.
- Werewolf roles, votes, night actions, seer logs and medium logs are stored in private D1 sessions. The personalized response limits each viewer to the information allowed for their role; all roles are disclosed only after game over.
- Supabase Auth remains the identity provider. Only server-verified outcomes are sent idempotently to the existing Supabase win/loss and KC reward trigger path.
- `kuro-data-sync.js` marks Daifugo/Werewolf private sessions and action receipts as D1-authoritative to prevent older PostgreSQL outbox events from overwriting them.
- The Worker is deployed to Cloudflare at 100% traffic. `kurogames-online` Edge Function is ACTIVE v145 with `verify_jwt=true` and now acts as the compatibility/result-recording bridge for these game actions.
- At cutover, both Supabase and D1 had zero active rooms/game sessions for these two games; no in-progress match was moved or interrupted.
- Automated tests were added for Daifugo rules, Werewolf role privacy/faction checks and D1 routing. Signed-in two-browser gameplay E2E has not yet been performed and should be checked separately with real accounts.


### Online feature settings D1 migration checkpoint — 2026-11-29

- The authoritative writer for `game_online_settings` is now the Cloudflare Worker endpoint `/api/kuro-d1/game-settings`.
- `KURO_GAME_ONLINE_DB` is the primary settings database. Successful updates are mirrored to GAME DATA and STORE D1 so existing consumers continue to see the same feature values.
- `settings_get`, `settings_update`, `ranking_showcase_config_update`, and `leaderboard_modes` are handled by the Worker for Studio. The Studio online settings page and ranking-mode editor now call the D1 endpoint directly.
- The Worker validates the Supabase Auth access token, Game Studio security gate/admin permission, and D1 game ownership before any settings write. Public runtime reads return only feature flags for published games.
- `kurogames-online` remains as a gameplay compatibility Edge Function, but feature flags are read from the D1 Worker endpoint. Legacy settings actions are forwarded to D1; the old Postgres update branches were removed.
- The D1 game-save, room/multiplayer and ranking read endpoints now check `game_online_settings` in GAME ONLINE D1.
- `kuro-data-sync.js` marks `game_online_settings` D1-authoritative, so older PostgreSQL outbox events are acknowledged rather than replayed over the D1 settings.
- Supabase Auth remains the account identity provider. The Supabase `game_online_settings` table is retained as old compatibility data and is no longer the active source of feature settings.
- The nine existing settings rows were present in GAME ONLINE, GAME DATA and STORE before cutover. No settings were reset as part of this change.
- Automated helper/routing tests and signed-in end-to-end switching tests are separate checks; live multi-account UI testing remains required.




### Shop Studio and KURO Admin Store/banner D1 cutover — 2026-11-30

- Shop Studio dashboard, drafts, item create/update, soft-delete, restore, status, and membership administration now execute through `POST /api/kuro-economy/store` on the Cloudflare Worker. D1 derives the authenticated account from Supabase Auth, checks the D1 Security Gate and active Shop Studio membership, enforces owner-only membership changes, prevents removal/demotion of the last active owner, and checks account suspension before granting membership.
- Store item and draft tables (`kuro_store_items`, `kuro_store_design_drafts`, `kuro_store_studio_members`) are D1-authoritative when the existing Store D1 write-authority flag is enabled. The sync Worker creates the corresponding uniqueness/lookup indexes and acknowledges old Postgres outbox events instead of replaying them over those Store D1 records.
- Supabase Auth remains the identity provider. A compatibility row is still upserted to Postgres `kuro_store_studio_members` after a successful D1 membership change because existing Supabase Storage RLS checks that projection. The D1 membership record is the decision source; the Postgres row is not used to authorize Shop Studio writes.
- Shop Studio image uploads and media reads remain on Supabase Storage. Product image binaries are not moved into D1.
- The Admin Console's Store item list/save/deactivate actions now use the D1 economy handler. Home-banner list/save/delete actions use the authenticated Worker route `POST /api/kuro-d1/admin-content`, write to Backend D1, pass the D1 Security Gate, and record an Admin D1 audit event.
- The outbox sync route skips the Backend target for `kurogames_home_banners`, so an older PostgreSQL event cannot overwrite newer D1 banner edits. The public homepage banner reader already reads Backend D1.
- Portal announcements remain on Supabase for now: existing notification-center, KURO SNS and Games notification surfaces still read that table directly. Do not switch announcement writes alone until their user-facing read paths and compatibility projection are moved together.
- Automated tests now cover Shop Studio D1 ownership/suspension/last-owner rules, draft ownership, item metadata preservation and soft-delete, plus Admin banner authorization, validation, D1 writes and audit logging. CI syntax/tests are configured to run before Cloudflare deployment.

