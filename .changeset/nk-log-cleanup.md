---
"@ingram-tech/nk-log": patch
---

`LOG_LEVEL` values that name `Object.prototype` members (such as `constructor`) are no longer accepted as a level. Child loggers inherit their parent's resolved level instead of re-reading the environment, and `defaultFormatError`'s docs now say it does not walk `cause`.
