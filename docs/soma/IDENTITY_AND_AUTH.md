# Identity and auth

Target: one account and interoperable shared infrastructure where appropriate, separate independent products and one owner per domain. LATO remains local-first and must work without mandatory signup. Existing device-local DB and offline mode are preserved.

Current repository evidence: COTEK and LUCA use the shared Supabase project; TERON has local Room/KMP and separate sync contracts; TALA/LATO use local Drift/SQLite and explicit private GitHub mirror paths; PRIC/PARSE have distinct public/private and owner-approved delivery boundaries. Actual deployed project configuration and authentication behavior require runtime verification.

Plan: inventory current projects, auth providers, user ID mappings, RLS and redirect configuration; run a non-production shared identity proof of concept; validate two-account isolation, logout, token renewal, offline queues, replay and rollback; migrate apps individually only after explicit approval. Do not expose service-role keys, PATs, personal records or tokens. Do not apply migrations to live DB from this seed. Central migration governance is a target to be designed; preserve append-only existing histories.
