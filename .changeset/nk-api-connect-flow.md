---
"@ingram-tech/nk-api": minor
"@ingram-tech/nk-dev": patch
---

New `@ingram-tech/nk-api/connect`: the outbound connector handshake on
`/internal/connect/<provider>/{start,callback}`. `defineConnectFlow` binds
a random `state`, and the data the callback needs, to the browser in a
signed, httpOnly, path-scoped cookie; `callback` checks `state` against it
before trusting any provider error and returns the code and data or a
typed reason (`invalid_state`, `denied`, `provider_error`,
`missing_code`); `redirect` and `clear` end the flow. `createPkce` mints
an S256 pair. The subpath needs no Hono. The nk-dev guide points connect
routes at it.
