---
"@ingram-tech/nk-dev": minor
"@ingram-tech/nk-auth": patch
---

New oxlint rule `nextkit/no-hand-rolled-redirect-check`, on as an error in
the shared config. It flags the local-path check sites write for `?next=` /
`?redirectTo=`: `X.startsWith("/")` and `X.startsWith("//")` on the same
expression in one function with exactly one of them negated (any order,
the De Morgan form, or split across two guards), and a regex literal
starting `^\/(?!\/)`. That check lets `/\evil.com` and control-character
forms through; the message points to `safeNext` from
`@ingram-tech/nk-auth/redirect`. A site that has one fails `nk lint` until
it switches. The agent guide now names the rule and nk-auth's password
reset revocation.
