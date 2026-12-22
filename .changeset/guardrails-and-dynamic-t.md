---
"@ingram-tech/nk-dev": minor
"@ingram-tech/nk-i18n": minor
---

- `nk-dev`: pass `--report-unused-disable-directives` on `nk lint` / `nk check`, add `nextkit/no-error-cast` to reject `as Error` casts, and extend `nextkit/no-radix-props-on-base-ui` to catch stale `data-radix-*` DOM selectors.
- `nk-i18n`: add `createDynamicT` and `DynamicTranslator` for callers that translate runtime-resolved keys without `as unknown as` casts.
