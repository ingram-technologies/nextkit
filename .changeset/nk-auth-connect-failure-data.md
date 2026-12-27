---
"@ingram-tech/nk-auth": minor
---

`defineConnectFlow`'s callback returns the flow's `data` on `denied`,
`provider_error` and `missing_code` as well as on success: `state` is
verified by then, so a site can land a failed connect back where it
started.
