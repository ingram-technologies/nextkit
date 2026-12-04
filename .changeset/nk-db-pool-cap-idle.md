---
"@ingram-tech/nk-db": minor
---

`createPool` caps every pool at `DATABASE_POOL_MAX`, including one given its own `connectionString` (it used to fall back to pg's 10, so Better Auth pools built with `createAuthPool` or an explicit url were uncapped). Remote pools now close idle clients after 5 s and register with Vercel's `attachDatabasePool`, so Fluid instances release their connections before suspending. New options: `idleTimeoutMillis`, `applicationName`.
