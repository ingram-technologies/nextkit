---
"@ingram-tech/nk-auth": minor
---

Better Auth 1.7.31: `better-auth` and every `@better-auth/*` peer are pinned to
exactly `1.7.31`. 1.7.30-1.7.31 change no Postgres table, so there is no chain
delta and no migration to run first; a site bumps nk-auth and sets its pins to
`1.7.31` (`nk doctor` fails until it does). New RS256/PS256 JWT keys now default
to 3072-bit moduli; existing keys keep working.
