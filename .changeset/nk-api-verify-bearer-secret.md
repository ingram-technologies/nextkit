---
"@ingram-tech/nk-api": minor
"@ingram-tech/nk-dev": patch
---

New `@ingram-tech/nk-api/bearer` (also on the root entry): the
shared-secret gate for `/internal/worker/*` and `/internal/cron/*` routes.
`rejectUnlessBearerSecret(request, secrets)` returns `null` for a caller
holding any configured secret and otherwise the response to send (401, or
500 when none is configured); `verifyBearerSecret` is the constant-time
boolean underneath. The subpath needs no Hono. The nk-dev guide points
internal routes at it instead of a hand-rolled compare.
