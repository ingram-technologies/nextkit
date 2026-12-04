---
"@ingram-tech/nk-db": minor
---

`createPool` refuses a remote url under a test runner (`VITEST=true` or `NODE_ENV=test`), so integration tests can never reach a production database through a stray `DATABASE_URL`. Local hosts and unix sockets pass. Sites that carried their own `assert-local` guard can drop it.
