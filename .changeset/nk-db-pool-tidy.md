---
"@ingram-tech/nk-db": patch
---

`createPool` builds its pool in one place and reads `DATABASE_POOL_MAX` once; an invalid value reports in the same format as the rest of the environment. No behaviour change.
