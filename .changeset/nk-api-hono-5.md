---
"@ingram-tech/nk-api": minor
---

Hono 5 support. `@ingram-tech/nk-api/next` no longer imports `hono/vercel` (removed in hono 5): `createNextHandlers` forwards straight to `app.fetch`, so it works on any hono from 4.12 through 5 with no new dependency. The `hono` peer range is unchanged.

When a site moves its own `hono` to 5, read the [hono 5 migration guide](https://github.com/honojs/hono/blob/main/docs/MIGRATION.md). The changes most likely to bite an nk-api site:

- A non-`Error` value thrown from a handler now reaches `onError`, so nk-api's error handler logs it and returns the standard 500 envelope instead of letting it escape `app.fetch`.
- `c.req.json()` returns `unknown` and `c.req.query()` values may be `undefined`; validated routes (`c.req.valid(...)`) are unaffected.
- Signed cookies now sign the cookie name, so v4-issued signed cookies stop verifying once.
- Imports from `hono/<runtime>` adapters move to `@hono/<runtime>` packages.
