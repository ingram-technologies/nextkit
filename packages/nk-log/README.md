# `@ingram-tech/nk-log`

Zero-dependency namespaced structured logger for Ingram Technologies projects.

## Usage

```ts
import { createLogger } from "@ingram-tech/nk-log";

const log = createLogger("billing:sync");
log.info("Synced subscriptions", { count: 12 });
log.error("Sync failed", { organizationId, error });

const child = log.child("stripe");
child.warn("Rate limited", { retryAfterSeconds: 5 });
```

## Level filtering

The minimum level is resolved from `LOG_LEVEL` (`debug`, `info`, `warn`,
`error`), defaulting to `info` when `NODE_ENV === "production"` and `debug`
otherwise. Pass `minLevel` to override per logger.

## Error normalization

When `context` contains a non-string `error` key, it is formatted to a readable
string before being passed to `console`. Pass a custom `formatError` option to
plug in app-specific error formatting (for example, Drizzle error unwrapping or
coded refusal messages):

```ts
import { createLogger as createBaseLogger } from "@ingram-tech/nk-log";
import { toErrorMessage } from "@/lib/utils";

export const createLogger = (namespace: string) =>
	createBaseLogger(namespace, { formatError: toErrorMessage });
```
