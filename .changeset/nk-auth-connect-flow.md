---
"@ingram-tech/nk-auth": minor
"@ingram-tech/nk-dev": patch
---

New `@ingram-tech/nk-auth/connect`: connector OAuth, the outbound
handshake on `/internal/connect/<provider>/{start,callback}`.
`defineConnectFlow` binds a random `state`, and the data the callback
needs, to the browser in a cookie signed with `BETTER_AUTH_SECRET`,
httpOnly and path-scoped; `callback` checks `state` against it before
trusting any provider error and returns the code and data or a typed
reason (`invalid_state`, `denied`, `provider_error`, `missing_code`);
`redirect` and `clear` end the flow. `createPkce` mints an S256 pair.
The nk-dev guide points connect routes at it.
