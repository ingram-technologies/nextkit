---
"@ingram-tech/nk-auth": minor
---

A password reset ends delegated access. The new `revokeOnPasswordReset()`
plugin, included in `mcpAuthServer`, defaults
`emailAndPassword.revokeSessionsOnPasswordReset` to true (a value the site
sets wins) and, after a successful `/reset-password` or
`/email-otp/reset-password`, deletes the user's OAuth consents and marks
their OAuth access and refresh tokens revoked. nk-auth never sets
`onPasswordReset`, so a site's own revocations there keep running alongside.
A site that does not use `mcpAuthServer` adds `revokeOnPasswordReset()` to
`plugins`.
