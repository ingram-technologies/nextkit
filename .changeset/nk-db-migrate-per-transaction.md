---
"@ingram-tech/nk-db": minor
---

`runMigrations` / `nk-pg-migrate` commit each pending migration in its own transaction, so a migration can use an enum value an earlier pending one added (Postgres 55P04).
