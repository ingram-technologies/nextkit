---
"@ingram-tech/nk-auth": minor
---

`readApiKey` no longer reads the key's user: one round trip fewer per keyed request (three: the plugin's select by key hash and its two updates of the key row). **Breaking:** `ApiKeyIdentity.email` is gone; a site that needs the email looks it up from `userId`. The key row cascades with its user, so a valid key's user exists.
