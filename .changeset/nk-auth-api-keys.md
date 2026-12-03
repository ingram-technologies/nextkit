---
"@ingram-tech/nk-auth": minor
---

API keys for external systems: `apiKeys({ prefix })` and `readApiKey(auth, headers, { prefix })` from `@ingram-tech/nk-auth/api-keys`, on `@better-auth/api-key` (a new optional peer, pinned 1.7.29). A key belongs to a user, is hashed at rest, and is never accepted as a session: `readApiKey` resolves `Authorization: Bearer <prefix>...` to `absent`, `invalid` (with the plugin's code) or `valid` with the key's user, `metadata` and `permissions`, for the site to scope by. The `apikey` table ships in the chain as `0006_api_key` (uuid ids, `referenceId` a foreign key to `"user"(id)`, deny-all RLS): run `db:migrate` before deploying this version.
