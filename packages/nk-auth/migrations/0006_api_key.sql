-- @ingram-tech/nk-auth — API key table (better-auth 1.7.29).
--
-- The table `@better-auth/api-key` keeps its keys in, for the `./api-keys`
-- export. Every site gets it, as every site gets the OAuth tables (0004): an
-- unused table costs nothing, and the next Better Auth change to it lands once,
-- here.
--
-- Better Auth's own `getMigrations` output for `apiKey({ references: "user" })`,
-- made idempotent and schema-qualified, with the chain's id conventions (0005):
-- `id` is a uuid defaulting to `uuidv7()`, and `referenceId`, the owning user's
-- id under `references: "user"`, is a uuid foreign key to "user"(id), so a key
-- goes when its user does. `key` holds the SHA-256 of the key, never the key.
-- Plus the deny-all RLS hardening every table in this chain carries (0001).
--
-- Append-only: this file is hashed by the runner and must never be edited once
-- shipped. The next better-auth schema change goes in 0007.

create table if not exists "public"."apikey" ("id" uuid default uuidv7() not null primary key, "configId" text not null, "name" text, "start" text, "referenceId" uuid not null references "public"."user" ("id") on delete cascade, "prefix" text, "key" text not null, "refillInterval" integer, "refillAmount" integer, "lastRefillAt" timestamptz, "enabled" boolean, "rateLimitEnabled" boolean, "rateLimitTimeWindow" integer, "rateLimitMax" integer, "requestCount" integer, "remaining" integer, "lastRequest" timestamptz, "expiresAt" timestamptz, "createdAt" timestamptz not null, "updatedAt" timestamptz not null, "permissions" text, "metadata" text);
--> statement-breakpoint
create index if not exists "apikey_configId_idx" on "public"."apikey" ("configId");
--> statement-breakpoint
create index if not exists "apikey_referenceId_idx" on "public"."apikey" ("referenceId");
--> statement-breakpoint
create index if not exists "apikey_key_idx" on "public"."apikey" ("key");
--> statement-breakpoint
alter table "public"."apikey" enable row level security;
