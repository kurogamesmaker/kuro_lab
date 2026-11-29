# KURO AI connection rollout

## Current state

- Production code on `main` was not changed.
- The dedicated `kuro-game-code` D1 remains the primary game-code store; GitHub is the backup/source-control layer.
- Online matchmaking and game state remain in the existing Cloudflare D1 / Durable Object paths.
- The Aiven PostgreSQL service is `RUNNING`; its AI registry and session/result tables exist.
- The registry entry `kuro-ai-main` and `engine_enabled` remain disabled.
- The proposed connection branch is based on the latest `main` and keeps the old, diverged AI branch out of the merge path.

## Verification blocker

The archived Brain bundle at `kuro-ai/kuro-ai-source.tar.gz` fails `gzip -t` in GitHub Actions with `invalid compressed data -- format violated`. The AI source modules therefore cannot be restored or smoke-tested from the committed archive. The previous test archive is also not used by the current verification workflow.

Do not treat the previous local 0.1.1 test report as verification of this branch. The current branch's CI is blocked before module syntax and tests run.

## Required before a live connection

1. Recover/rebuild valid source files for the AI Brain and its tests; commit plain `.mjs` files rather than relying on the damaged tar archive.
2. Pass the current-main CI checks and game-rule/action validation tests.
3. Implement the trusted server-side AI identity, signed internal ticket, matchmaking seat lifecycle, and action runner.
4. Integrate UNO separately through the Durable Object because its private hands are encrypted per participant; Seven and Daifugo use their current D1-authoritative engines.
5. Configure the server-only connection to Aiven PostgreSQL and persist sessions/results without exposing credentials to browsers.
6. Run staged online tests while human-only rankings remain isolated.
7. Enable the AI registry only after end-to-end tests pass.

## Safety state

No AI matchmaking has been added to live queues. No production Worker, Durable Object, Supabase configuration, D1 production row, Aiven setting, or game-code delivery path was changed by this branch. No production deploy was performed.
