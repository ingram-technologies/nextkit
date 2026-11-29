---
"@ingram-tech/nk-auth": minor
---

Better Auth 1.7.29: `better-auth` and every `@better-auth/*` peer are pinned to
exactly `1.7.29`. 1.7.16-1.7.29 change no table, so there is no chain delta and
no migration to run first; a site bumps nk-auth and sets its pins to `1.7.29`
(`nk doctor` fails until it does).
