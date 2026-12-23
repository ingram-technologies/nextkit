---
"@ingram-tech/nk-auth": minor
---

`safeNext` moves to a zero-`next` subpath, `@ingram-tech/nk-auth/redirect`, so
client sign-in forms can import it, and takes `{ exclude }` path prefixes to
refuse (the sign-in surface, so a redirect cannot loop). `./server` still
re-exports it. Validate every redirect target read from a request with it
instead of a hand-rolled `startsWith("/")` check, which misses `/\evil.com`.
