---
"@ingram-tech/nk-dev": minor
"@ingram-tech/nk-i18n": minor
"@ingram-tech/nk-log": minor
---

- `nk-dev`: pass `--report-unused-disable-directives` on `nk lint` / `nk check`, add `nextkit/no-error-cast` and `nextkit/no-double-cast`, and extend `nextkit/no-radix-props-on-base-ui` to catch stale `data-radix-*` DOM selectors.
- `nk-i18n`: add `createDynamicT` and `DynamicTranslator` for callers that translate runtime-resolved keys without `as unknown as` casts.
- `nk-log`: new zero-dependency namespaced structured logger package (`createLogger`).
