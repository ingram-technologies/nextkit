# @ingram-tech/nk-log

## 0.2.1

### Patch Changes

- eb38db2: `LOG_LEVEL` values that name `Object.prototype` members (such as `constructor`) are no longer accepted as a level. Child loggers inherit their parent's resolved level instead of re-reading the environment, and `defaultFormatError`'s docs now say it does not walk `cause`.

## 0.2.0

### Minor Changes

- 6f67f80: - `nk-dev`: pass `--report-unused-disable-directives` on `nk lint` / `nk check`, add `nextkit/no-error-cast` and `nextkit/no-double-cast`, and extend `nextkit/no-radix-props-on-base-ui` to catch stale `data-radix-*` DOM selectors.
  - `nk-i18n`: add `createDynamicT` and `DynamicTranslator` for callers that translate runtime-resolved keys without `as unknown as` casts.
  - `nk-log`: new zero-dependency namespaced structured logger package (`createLogger`).
