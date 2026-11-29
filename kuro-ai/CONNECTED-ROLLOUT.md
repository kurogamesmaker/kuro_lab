# KURO AI connection rollout

## Current state

- The current `main` branch is the source of truth for the production KURO Lab Worker.
- The dedicated `kuro-game-code` D1 remains the primary game-code store; GitHub is the backup/source-control layer.
- The online room/matchmaking system uses `kuro-game-online` D1 and the existing Durable Object Worker.
- The existing AI Brain package is archived in this branch and is restored by the verification/deployment workflow.
- AI registry entry `kuro-ai-main` remains disabled while the integration is being tested.

## Integration boundaries

1. Never accept an AI player ID or decision supplied by a browser.
2. The server owns AI identity, queue insertion, session IDs, turn execution, and action IDs.
3. AI decisions use only the AI player's own private hand plus public opponent information.
4. Existing D1 / Durable Object game handlers remain the final action validators.
5. Human-only ranking data must remain separate from AI match results.
6. No change to the dedicated game-code D1 delivery path.

## Rollout sequence

1. Verify the archived Brain package against the current main baseline.
2. Add an internal, server-only session runner for D1-authoritative games (Seven and Daifugo).
3. Extend the UNON Durable Object separately; its server-only deck, player-specific encrypted hands, and WebSocket ticket lifecycle must remain authoritative.
4. Add per-game AI matchmaking eligibility behind an explicit server-side feature flag.
5. Add session/result persistence to the existing Aiven database only after a secure service connection is configured.
6. Enable the registry only after end-to-end tests with a real KURO account and the AI participant pass.

## Not enabled yet

This branch deliberately does not enable AI matchmaking, alter human queues, or modify the AI registry state. It prepares and validates the integration without putting incomplete AI seats into live matches.
