# @ingram-tech/nk-auth

Composable [Better Auth](https://better-auth.com) presets for Next.js apps, spread
into your *own* `betterAuth()` call. This is not a `betterAuth()` wrapper: your app
stays plain Better Auth, so plugin type inference survives. Import only what you
need from focused subpaths.

`better-auth`, `pg`, `@better-auth/passkey` are peer dependencies, so there is
exactly one Better Auth copy in the app. `@better-auth/passkey` is optional:
only `./client/passkey` imports it at runtime.

| Export (subpath) | For |
| --- | --- |
| `authEnv`, `authSecret`, `isConfigured` (`./`) | env validation — `authEnv()` returns the full `{ secret, baseURL, databaseUrl }` bundle; `authSecret()` resolves just the secret (with the prod/dev rule) for apps that derive their own `baseURL` / DB connection |
| `backendJwtOptions` / `verifyBackendJwt` (`./jwt`) | a JWT for your own backend API (custom `audience`; `ids` mints `sub` as the public user id) |
| `nkOrganizationDefaults`, `lastActiveOrganizationHooks`, `lastActiveOrganizationUserField` (`./organization`) | org-plugin defaults + active-org restore/persist |
| `createAuthPool` (`./pool`) | **deprecated** — alias of `createPool` from [`@ingram-tech/nk-db`](../nk-db); inject your app's shared pool instead |
| `makeEmailSenders`, `makePasskeyOptions`, `passkeyOptionsForBaseUrl`, `uuidGenerateId` (`./`) | email hooks, passkeys (`passkeyOptionsForBaseUrl` derives `rpID`/`origin` from a single base URL), JS-minted UUIDv7 ids for a site that owns text-id auth tables (on the shipped chain, use `generateId: "uuid"`, see [§1](#1-apply-the-schema)) |
| `mcpAuthServer`, `mcpDiscovery`, `loopbackClientsAsNative` (`./mcp`) | the site as an MCP authorization server (`@better-auth/mcp` + Client ID Metadata Documents), and its root discovery routes; see [MCP authorization server](#mcp-authorization-server) |
| `apiKeys`, `readApiKey`, `ApiKeyIdentity` (`./api-keys`) | revocable, scoped API keys for external systems, verified by the site's API layer and never accepted as a session; see [API keys](#api-keys) |
| `publicSessionIds`, `encodeSessionIds`, `publicAuthIds`, `authUserId`, `authOrganizationId`, `publicUserId` (`./`, `./server`) | Better Auth plugin putting user and organization ids in public form (`usr_…`, `org_…`) on Better Auth's own HTTP surface, `/organization/*` included, the same rewrite for `auth.api.*` results, and the one-id conversions to and from what `auth.api.*` takes; see [Gate routes](#5-gate-routes-without-the-redirect-loop), "public ids" |
| `revokeOnPasswordReset` (`./`) | Better Auth plugin: a password reset ends the user's sessions and the OAuth grants the site issued; included in `mcpAuthServer`. See [Passwords](#6-passwords-change-set-and-reset), "A reset ends delegated access" |
| `sessionLifetime` (`./`) | Better Auth plugin capping a sliding session at `createdAt + maxAge`; see [Gate routes](#5-gate-routes-without-the-redirect-loop), "Session lifetime" |
| `bcryptPassword` (`./`) | **legacy only** — bcrypt verifier for apps with pre-existing bcrypt hashes. New apps omit it (Better Auth defaults to scrypt). See [Migrating bcrypt passwords to scrypt](#migrating-bcrypt-passwords-to-scrypt) |
| `createAuthHelpers`, `safeNext` (`./server`) | validated App Router session helpers (`getSession` / `getUser` / `requireSession` / `requireUser` / `signInTarget` / `redirectIfAuthenticated`), request-memoized via React `cache()`, with automatic `next` + stale-cookie signalling; `safeNext` re-exported from `./redirect` |
| `safeNext`, `SafeNextOptions` (`./redirect`) | validates a post-sign-in redirect param (`?next=`, `?redirectTo=`): an internal path or null, refusing protocol-relative, backslash and control-character forms, plus any `exclude` prefixes (the sign-in surface, so a redirect cannot loop). No `next` import, so client sign-in forms can use it. Every redirect target read from a request goes through it; nk-dev's `nextkit/no-hand-rolled-redirect-check` flags the hand-written `startsWith("/")` form. If nextkit grows a security package, this moves there and nk-auth re-exports it |
| `createAuthMiddleware`, `withAuthPathHeader`, `clearStaleSession`, `renewSession` (`./middleware`) | loop-safe proxy middleware: gates unauthenticated users off protected paths, preserves `next`, clears a stale session cookie so a bad session self-heals, and (given `auth`) keeps an active session alive; the last three are its halves, for a site with its own proxy |
| `usePasskeyAutofill`, `PASSKEY_AUTOFILL_EMAIL`, `totpEnrollment` (`./client`; `totpEnrollment` also at `./totp`) | sign-in and security-page pieces that work with password managers; see [Password managers](#7-password-managers-passkeys-and-2fa) |
| `passkeyClient` (`./client/passkey`) | the passkey client plugin, apart from `./client` so a site without `@better-auth/passkey` builds |
| `passkeyEndpoints`, `changePasswordRedirect` (`./well-known`) | the `/.well-known` route handlers password managers look for |

> **Data access + RLS** is owned by [`@ingram-tech/nk-db`](../nk-db); see §3.
>
> **Backend-JWT + org sites** (a backend API plus the org plugin): compose your
> app's shared nk-db pool, `backendJwtOptions({ audience })`,
> `nkOrganizationDefaults`, and `lastActiveOrganizationHooks(pool)` in your
> `betterAuth()`; verify backend tokens with `verifyBackendJwt`. Keep
> app-specific bits (SSO restrictions, permissions/roles, connectors) in the app.

## Install

```bash
bun add @ingram-tech/nk-auth better-auth @better-auth/passkey pg bcrypt
```

Set the env contract (validated by `keys.ts`):

```dotenv
BETTER_AUTH_SECRET=…            # openssl rand -hex 32
BETTER_AUTH_URL=https://example.com
DATABASE_URL=…                  # direct Postgres connection (:5432)
```

Outside production, `BETTER_AUTH_SECRET` falls back to a well-known insecure
placeholder, so local dev and tests run without setting it (a warning is logged).
In production it stays required — a missing secret throws at startup.

If your app derives its own `baseURL` and opens its own database connection, it
may not want `authEnv()`'s all-or-nothing bundle (which also requires
`BETTER_AUTH_URL` and `DATABASE_URL`). Take just the secret — same prod/dev rule —
with `authSecret()`:

```ts
import { authSecret } from "@ingram-tech/nk-auth";

export const auth = betterAuth({
	database: myOwnDirectPool,
	secret: authSecret(), // required in prod, dev placeholder otherwise — owned here
	baseURL: myOwnBaseUrl,
	// ...
});
```

Do this instead of re-implementing the prod-required / dev-placeholder rule in
the app: the security-sensitive default then lives in exactly one place.

## 1. Apply the schema

nk-auth **owns its auth tables as its own migration chain** — the versioned SQL
files it ships in `migrations/`, journaled separately from your app's `drizzle/`
migrations. You don't copy anything in; you point the runner at the shipped
folder. It creates Better Auth's tables (`user`, `session`, `account`,
`verification`, `jwks`, `passkey`, the OAuth provider's `oauth*` and the
API key plugin's `apikey`), types
every entity id and every column referencing one as `uuid` with a `uuidv7()`
default (PostgreSQL 18), and puts **deny-all RLS** on all of them (Better Auth
reaches them through its own privileged connection).

Because the database mints the ids, the instance must say so:
`advanced: { database: { generateId: "uuid" } }`. Not `uuidGenerateId`, not
`false`: Better Auth's single-use records (the lock that promotes an
unverified account on a magic-link or email-OTP sign-in, an OAuth client
assertion's `jti`) key their row on a deterministic id that only the `"uuid"`
strategy shapes as a uuid, so any other setting fails those flows at a
customer's sign-in. `createAuthHelpers` checks it on the first session read
(`AuthIdStrategyError`) once the database records the whole chain.

Your own tables reference the user as `uuid` too, with a real foreign key:
`idColumn("user").references(...)` in Drizzle, `user_id uuid references
"user"(id)` in SQL. Only values that are not ids of these rows stay `text`:
`account.accountId` (the provider's subject), `passkey.credentialID`,
`verification.identifier`, tokens, and the OAuth `clientId` / `referenceId`.
Tables a site adds for other plugins (organization, two-factor, ...) follow
the same shape, and need the default too, since the `"uuid"` strategy leaves
every id to the database: `"id" uuid primary key default uuidv7()`. See [db-package.md § "The nk-auth migration
chain"](../../docs/db-package.md#the-nk-auth-migration-chain) for the full model.

The auth chain runs **before** your app chain, because your app tables FK to
`user`.

**Production / deploy** — add the auth chain to your `db:migrate` script,
auth-first, on its own journal table:

```jsonc
// package.json
"scripts": {
  "db:migrate": "nk-pg-migrate --migrations node_modules/@ingram-tech/nk-auth/migrations --table __nkauth_migrations && nk-pg-migrate"
}
```

The first invocation applies (and journals) nk-auth's chain; the second applies
your app's `drizzle/` chain. Both are idempotent and drift-checked, so re-running
is a no-op — see the [`nk-pg-migrate` runner](../../docs/db-package.md#migrations).

**Local dev** — nothing to do. `nk dev` resolves nk-auth and applies its chain to
the local PGlite database automatically, before your `drizzle/` migrations.

**Tests** — when a test needs the auth tables, pass the shipped folder to
`createTestDb` as a dependency chain (applied first, own journal table):

```ts
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const authMigrations = join(
	dirname(createRequire(import.meta.url).resolve("@ingram-tech/nk-auth/package.json")),
	"migrations",
);

const db = await createTestDb({
	dependencyMigrations: [{ folder: authMigrations, table: "__nkauth_migrations" }],
});
```

## Upgrading Better Auth

`better-auth` and `@better-auth/*` move **only with nk-auth**, and a site pins
them to the exact version nk-auth's `peerDependencies` names (currently
`1.7.31`), never a range. That covers every `@better-auth/*` package a site
declares (`passkey`, `mcp`, `oauth-provider`, `cimd`), since they peer on each
other at the exact same version. `nk doctor` fails on a site whose pin differs, and on
a range. The reason is the schema: a Better Auth version that changes a table
ships here as the next `000N_*.sql` in the chain, with `src/migrations.test.ts`
diffing the applied chain against that version's `getAuthTables()`, so package
and schema cannot drift apart inside this repo. A site that bumps `better-auth`
on its own reopens the gap this closes.

Each bump then follows one order on every site, no exceptions:

1. bump `@ingram-tech/nk-auth` and set `better-auth` to the version it names;
2. run `db:migrate` against the **target** database (the auth chain first, as
   the script above does);
3. deploy that commit.

Migrating first is always safe: a chain delta is written so the version still
running tolerates it. Deploying first is what broke sign-in across the fleet
twice, so `createAuthHelpers` now checks, once per process on the first session
read, that the chain recorded in the database is not behind the installed
package, and throws `AuthChainNotAppliedError` naming the missing files instead
of letting sign-in fail somewhere downstream. The check runs when the
instance's `database` is a `pg` Pool and the database records the chain; a site
that owns Better Auth's tables in its own baseline never records it and is
skipped. Call `assertAuthChainApplied(pool)` from `instrumentation.ts` or a
health check to fail a deploy even earlier, and pass `chainCheck: false` to
the helpers to opt out.

**The 1.7 detour.** Better Auth 1.7.0 to 1.7.2 keyed accounts on a new
`account.issuer` column (NOT NULL, unique with `accountId`); nk-auth 0.16.0
shipped that as `0002_better_auth_1_7`, backfilling `issuer` with exactly the
value 1.7.2 writes per provider. A provider whose issuer is per-tenant or
discovered at runtime (`microsoft`, `cognito`, `paybin`, the generic-oauth
plugin) cannot be derived, so 0002 refuses and names the `providerId`s. Better
Auth 1.7.3 then reverted the whole change (accounts are keyed on
`(providerId, accountId)` again, and upstream has committed to keeping the
core schema fixed for the rest of v1), and 1.7.3+ never writes `issuer`, so
0002's NOT NULL rejects every sign-up until it is relaxed. nk-auth 0.17.0 ships
`0003_better_auth_1_7_3`, which drops the index and the NOT NULL and leaves the
column nullable and unread; it is safe under 1.7.2 and 1.7.3+ alike. A 1.6
database applies 0002 and 0003 back to back, and where 0002 refuses a provider,
set `issuer` to any placeholder: the value is never read again. Dropping the
column is a later, optional delta, possible once no 1.7.2 site remains.

**From 1.7.5, Better Auth checks the schema before every endpoint.** The first
call into any endpoint, `getSession` included, compares the database with what
the configuration writes, and while it fails every auth call throws "Database
schema mismatch". It fails on a missing table or column, and also on a column
Better Auth does not write that is NOT NULL with no default. So a site that
owns its auth tables in its own chain (not this shipped one) must make sure no
such column survives: a 0002-style NOT NULL `account.issuer` with no 0003-style
relax breaks sign-in outright, not just sign-up. The check runs once per
process and caches a clean result. It needs a database: a unit test that
reaches a real `getSession` without one now throws instead of returning
`null`, so mock the session seam there. `advanced.database.validateSchema:
false` turns the check off, but it is the guard that turns this drift into a
loud error instead of failed inserts, so keep it on in production.

> **Adopting from the old copy-in model?** Earlier versions told you to `cp` the
> baseline into your own `drizzle/` chain. If you already did, keep that file
> (deleting an applied migration causes journal drift) and just add the auth-chain
> invocation above: its DDL is all `… if not exists`, so it no-ops against your
> existing tables and simply records the nk-auth journal. New auth migrations then
> flow through the shipped chain from here on.

## Upgrading to uuid ids (0005)

nk-auth 0.27 ships `0005_uuid_ids`, which moves every entity id the chain
created from `text` to `uuid` (list in [§1](#1-apply-the-schema)), defaulting
to `uuidv7()`. On a live database it:

- converts, with them, every column of every table (yours included) holding a
  foreign key to a converted column, transitively, dropping and re-creating
  those foreign keys from their own definitions (`on delete` and all);
- refuses, naming each `table.column` and the number of offending rows, when
  any of those columns holds a value that is not a hyphenated uuid, and
  changes nothing (a site that minted `usr_…` or nanoid ids into `user.id`
  must rewrite them first);
- refuses, naming them, while a view, rule, policy or trigger depends on one of
  those columns (ALTER TYPE cannot carry it across: drop, migrate, re-create);
- deletes expired verification and client-assertion rows whose id is not a
  uuid (dead single-use markers), and asserts row and value counts after the
  rewrite;
- needs PostgreSQL 18 (`uuidv7()`), and refuses on anything older.

It is one transaction: a refusal leaves the database exactly as it was.

**Your own migrations.** On a fresh database (tests, `nk dev`, a new
environment) the auth chain now creates `"user".id uuid` before your chain
runs, so an applied migration of yours that declares
`user_id text references "user"(id)` can no longer run there. Re-baseline
those declarations to `uuid` in the same release: edit the column type in
those files (and the Drizzle snapshot, or let `db:generate` emit the matching
`alter ... type uuid`, a no-op on a converted database), `nk migrations
--reseal`, and reconcile each existing database's journal with
`nk-pg-migrate --baseline` once 0005 has converted its columns. This is the
one sanctioned edit of applied migrations, the squash path in
[db-package.md](../../docs/db-package.md#the-seal-applied-migrations-are-immutable).

**Order, on every database the site has (production, demo, staging):**

1. bump `@ingram-tech/nk-auth`, set `advanced.database.generateId` to
   `"uuid"`, and make the cleanup below;
2. `db:migrate` against the target database. The auth chain first:
   `nk-pg-migrate --migrations node_modules/@ingram-tech/nk-auth/migrations --table __nkauth_migrations`
   (a refusal names what to fix and changes nothing). Then the site chain:
   plain `nk-pg-migrate` if your migrations did not change, or
   `nk-pg-migrate --baseline` if you re-baselined them above (with no other
   migration of yours pending);
3. deploy that commit.

Migrating first is safe for the version still running: it keeps minting ids
with `uuidGenerateId`, UUIDv7 strings a uuid column takes, and reads them back
as the same strings. Two of its flows fail between the migrate and the deploy:
promoting an unverified account through a magic link or email OTP, and an
OAuth client assertion, which write a non-uuid deterministic id until the new
configuration ships. Deploying first is worse: `"uuid"` leaves session and
account ids to a database default the text columns do not have, so every
sign-in fails, and `createAuthHelpers` throws `AuthChainNotAppliedError`.

**Cleanup, once the columns are uuid.** Every workaround for text user ids
goes:

- a `userIdColumn` helper (a `text` column that skins `usr_…` by hand):
  delete it and use `idColumn("user")` from `@ingram-tech/nk-db/id/drizzle`
  for every user reference, the Drizzle stub of the `user` table included;
- `generateId: uuidGenerateId` (or `false`): replace with `"uuid"`;
- `::uuid` / `::text` casts on `"user".id`, `session."userId"` and your user
  reference columns in SQL, RLS policies and functions: drop them. A
  comparison with a column that is still `text` now needs a cast instead
  (`uuid = text` has no operator), and so does a raw query that binds one
  parameter to both a text and a uuid column (`$1::text`, `$1::uuid`);
- a text copy of the user id kept only because `"user".id` was not uuid:
  make it a `uuid` foreign key.

`authUserId` / `publicUserId` stay: they convert between the public `usr_…`
form and the raw id, whatever its column type.

## MCP authorization server

A site whose people connect their own MCP clients (Claude, Codex, …) signs them
in through OAuth. `@ingram-tech/nk-auth/mcp` is that setup, once:

```ts
// src/lib/auth.ts
import { mcpAuthServer } from "@ingram-tech/nk-auth/mcp";
import { jwt } from "better-auth/plugins";

export const auth = betterAuth({
	// ...
	plugins: [
		jwt(), // signs the access tokens; a resource server checks them against /auth/jwks
		...mcpAuthServer({
			resource: "https://example.com/api/mcp", // tokens are audience-bound to it
			loginPage: "/login",
			consentPage: "/consent",
		}),
	],
});
```

Add `@better-auth/mcp`, `@better-auth/oauth-provider` and `@better-auth/cimd`
at the version nk-auth pins. The tables are in the chain (`0004_oauth_provider`),
so `db:migrate` is the whole schema step.

What the preset decides, so a site doesn't rediscover it:

- **Client ID Metadata Documents** (`@better-auth/cimd`, profile
  `mcp-2026-07-28`), the way MCP now identifies a client, **and** dynamic
  registration without a credential, which every client older than that still
  needs. Registration grants nothing; the consent page is where a person decides.
- **Loopback clients are native.** DCR defaults a client to `web`, which may not
  redirect to `http://localhost`, and most MCP CLIs omit `application_type`, so
  without this no CLI can register (RFC 8252 §7.3).
- **A password reset revokes the grants.** `revokeOnPasswordReset` rides along:
  the user's consents go and their access and refresh tokens are marked
  revoked, so a client the previous holder of the password connected stops
  working. It also ends the user's sessions; see [§6](#6-passwords-change-set-and-reset).
- **Discovery at the origin root.** The issuer is `<origin>/auth`, and RFC 8414
  puts its metadata at `/.well-known/oauth-authorization-server/auth`, which the
  `/auth` handler can't serve. Mount `mcpDiscovery(auth)`'s handlers at
  `src/app/.well-known/{oauth-authorization-server,openid-configuration,oauth-protected-resource}/[[...path]]/route.ts`.

The consent page is yours: verify the signed query with
`verifyOAuthQueryParams(query, (await auth.$context).secret)`, name the client
from `auth.api.getOAuthClientPublic`, never from the URL, and answer with
`authClient.oauth2.consent({ accept })` (`oauthProviderClient()` from
`@better-auth/oauth-provider/client` on the auth client).

Protect an MCP route in the same app with `requireMcpAuth(auth, handler, { resource })`
from `@better-auth/mcp`. A resource server elsewhere verifies the JWT against
`<origin>/auth/jwks` with issuer `<origin>/auth` and its own URL as audience.
More than one resource (one per tenant, say) is an `oauthResource` row each; see
`resources` in the oauth-provider options.

### From the 1.6 `mcp()` or `oidcProvider()` plugin

1.7 removed both. Their grants lived in `oauthApplication`, `oauthAccessToken`
and `oauthConsent`; `0004` drops those three where it finds the old shape and
creates the 1.7 tables, so every connected client signs in once more. In order:

1. bump nk-auth, pin `better-auth` and the `@better-auth/*` packages to its
   version, replace the plugin with `mcpAuthServer`, and drop the site's own
   copy of the old tables from its chain (a fresh database must not build them);
2. `db:migrate` against the target database (the old plugin's endpoints stop
   answering from here until the deploy lands; sign-in is untouched);
3. deploy.

Endpoints moved from `/auth/mcp/*` to `/auth/oauth2/*`, and `/auth/mcp/get-session`
is gone: a resource server that introspected there verifies the JWT instead.

## API keys

An external system (an integrator's server, a script, an MCP client that
cannot do OAuth) gets an API key: a revocable credential, scoped by the site,
that is **not** a login session. `@ingram-tech/nk-auth/api-keys` is
`@better-auth/api-key` set up that way:

```ts
// src/lib/auth.ts
import { apiKeys } from "@ingram-tech/nk-auth/api-keys";
import { bearer } from "better-auth/plugins";

export const auth = betterAuth({
	// ...
	plugins: [
		bearer({ requireSignature: true }), // session bearers, if the site has them
		...apiKeys({ prefix: "fin_" }),
	],
});
```

Add `@better-auth/api-key` at the version nk-auth pins. The table is in the
chain (`0006_api_key`), so `db:migrate` is the whole schema step.

What the preset decides:

- **A key is never a session.** The plugin's `enableSessionForAPIKeys` stays
  off, so `getSession` and every `/auth/*` endpoint ignore a key: it cannot
  change the email or password, delete the account or mint more keys. A
  signed-only `bearer()` ignores it too (a key has no signature dot).
- **A key belongs to a user** (`references: "user"`, `referenceId` a uuid
  foreign key to `"user"(id)`, deleted with the user) and acts as that user.
- **Hashed at rest**; `start` keeps the prefix plus six characters for display.
- **No database rate limiting by default** (rate-limit at the edge; pass
  `rateLimit` to turn it on). No expiry unless the creator asks, 365 days at
  most (`keyExpiration` overrides).

Resolve the caller in the site's API layer, before the session:

```ts
import { readApiKey } from "@ingram-tech/nk-auth/api-keys";

const key = await readApiKey(auth, request.headers, { prefix: "fin_" });
if (key.status === "invalid") return unauthorized(); // never fall through to cookies
if (key.status === "valid") {
	const { userId, metadata, permissions } = key.identity;
	// act as userId, narrowed by metadata / permissions
}
// "absent": no key; resolve the session as usual
```

`readApiKey` takes `Authorization: Bearer <key>` only when the token starts
with the prefix; anything else is `absent`. A key that does not verify
(unknown, revoked, disabled, expired, rate-limited) is `invalid` with the
plugin's error `code`. `userId` is the raw uuid: `publicUserId(userId, ids)`
for the public form; the user is not read (the key cascades with it), so a
site that needs the email looks it up. Each verification is three round trips:
the plugin's select by key hash, then two updates of the key row (`lastRequest`,
`updatedAt`) that no plugin option skips in database storage, so `lastRequest`
is an exact "last used". An expired key is deleted when presented.

**Scoping is the site's.** `metadata` (an organization, a read-only flag) and
`permissions` (`{ invoices: ["read"] }`) only ever narrow what the user may
do: re-check the user's access to whatever `metadata` names, since a signed-in
user may set metadata on their own keys.

Create keys server-side, from a settings page's action:

```ts
const { key, id, start } = await auth.api.createApiKey({
	body: {
		userId, // raw uuid (`authUserId(publicId, ids)`)
		name: "Accounting export",
		expiresIn: 60 * 60 * 24 * 90, // seconds
		metadata: { organizationId },
		permissions: { invoices: ["read"] },
	},
});
// show `key` once; store nothing, the hash is in `apikey`
```

Pass no `headers` there: with headers the plugin treats the call as a client
request and refuses `permissions`. Revoke with
`auth.api.deleteApiKey({ body: { keyId }, headers })` or disable with
`auth.api.updateApiKey({ body: { keyId, userId, enabled: false } })`.

Better Auth also serves `/auth/api-key/{create,list,get,update,delete}` for
the client (`apiKeyClient()` from `@better-auth/api-key/client`). They require
a session, act only on the signed-in user's own keys, and refuse
`permissions` and the rate-limit fields; `metadata` is accepted.

## Connector OAuth (`/internal/connect`)

The other direction from sign-in: the app as a provider's OAuth client (or app
installer) on `/internal/connect/<provider>/{start,callback}`. One flow per
provider binds a random `state`, and whatever the callback needs, to the browser
in a cookie signed with `BETTER_AUTH_SECRET` (via `authSecret()`), httpOnly and
scoped to `/internal/connect/<provider>`. The callback checks the returned
`state` against that cookie before it trusts anything else in the query, and
every response built through the flow clears the cookie, so a flow is single-use.

```ts
import { createPkce, defineConnectFlow } from "@ingram-tech/nk-auth/connect";

export const acmeConnect = defineConnectFlow({
	provider: "acme",
	data: z.object({ orgId: z.string(), verifier: z.string() }),
});

// start/route.ts: gate the session, then
const pkce = createPkce();
return acmeConnect.start({
	data: { orgId: org.id, verifier: pkce.verifier },
	authorizeUrl: (state) => acmeAuthorizeUrl({ state, challenge: pkce.challenge }),
});

// callback/route.ts
const result = acmeConnect.callback(request);
if (!result.ok) return acmeConnect.redirect(`/settings?error=${result.reason}`);
// Re-check the session and permission on result.data.orgId: the cookie proves
// where the flow started, not that the user may still connect.
await storeAcme(result.data.orgId, await exchange(result.code, result.data.verifier));
return acmeConnect.redirect("/settings?connected=acme");
```

A failed callback says why: `invalid_state` (no cookie, a forged or expired one,
or a mismatched `state`), `denied` (`error=access_denied`), `provider_error`
(with `error` and `description`), or `missing_code`. Past `invalid_state` the
cookie is genuine, so those failures carry the flow's `data` too, for landing the
user back where they started. Pass `{ requireCode: false }`
for a callback with no code, such as a GitHub App install, and read the extras
from `result.params`. `start` takes `respond` to return something other than a
redirect, such as `Response.json({ url })` for a flow started by `fetch`, and
`path` only for a callback still registered outside `/internal/connect`.
Sessions, permissions, the token exchange and where the connection is stored
stay in the site.

## 2. Configure the server

Your app calls `betterAuth` itself and spreads in the presets, which keeps full
Better Auth type inference at the call site, so `auth.api.*` stays typed.

```ts
// lib/auth.ts
import { passkey } from "@better-auth/passkey";
import { fromAddress, sendEmail } from "@ingram-tech/nk-email";
import {
	authBasePath,
	authEnv,
	makeEmailSenders,
	passkeyOptionsForBaseUrl,
	revokeOnPasswordReset,
} from "@ingram-tech/nk-auth";
import { betterAuth } from "better-auth";
import { pool } from "@/lib/db"; // the ONE shared createPool() from @ingram-tech/nk-db

const env = authEnv();
// Render a real template per `kind` — these are the first mails a user ever
// gets from you. `text: url, html: url` ships a bare link that reads as
// phishing; see "Auth emails" below.
const email = makeEmailSenders(async ({ kind, to, url, user, newEmail }) => {
	const { subject, html, text } = await renderAuthEmail({ kind, url, user, newEmail });
	sendEmail({ to, from: fromAddress("Example"), subject, html, text });
});

export const auth = betterAuth({
	database: pool, // inject the shared pool — exactly one pool per process
	secret: env.secret,
	baseURL: env.baseURL,
	basePath: authBasePath, // mount at /auth, not the framework default /api/auth
	// The database mints every id (uuid columns, `uuidv7()` default); see §1.
	// Public `usr_…` / `org_…` forms come from `publicSessionIds` and the
	// helpers' `ids` (§5), never from the stored id.
	advanced: { database: { generateId: "uuid" } },
	emailAndPassword: {
		enabled: true,
		// Better Auth hashes with scrypt by default. Only apps carrying
		// pre-existing bcrypt hashes set `password: bcryptPassword` (legacy).
		sendResetPassword: email.sendResetPassword,
	},
	emailVerification: { sendVerificationEmail: email.sendVerificationEmail },
	user: {
		// Confirms the move from the CURRENT address. Note the name: it is
		// `sendChangeEmailConfirmation`, and betterAuth() does not
		// excess-property-check, so a wrong name here silently never fires.
		changeEmail: {
			enabled: true,
			sendChangeEmailConfirmation: email.sendChangeEmailConfirmation,
		},
	},
	socialProviders: {
		google: {
			clientId: process.env.GOOGLE_CLIENT_ID ?? "",
			clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
		},
	},
	plugins: [
		// Single sign-in origin: derive rpID (host) + origin from the base URL.
		// For multi-origin / parent-domain sites use makePasskeyOptions({ rpId,
		// rpName, origin }) and pass the registrable domain explicitly.
		passkey(passkeyOptionsForBaseUrl(env.baseURL, "Example")),
		// A password reset ends every session and OAuth grant (§6). Already in
		// mcpAuthServer; a site without it adds this.
		revokeOnPasswordReset(),
	],
});
```

```ts
// src/app/auth/[...all]/route.ts — a standard Next.js route handler.
// Lives at /auth (set via `basePath: authBasePath`), NOT /api/auth: auth is a
// user-facing surface (sign-in, OAuth callbacks), not an internal machine API.
import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
export const { GET, POST } = toNextJsHandler(auth);
```

## Auth emails

`makeEmailSenders(send)` returns the three callbacks Better Auth needs. Every
message reaches your `send` with a **`kind`** discriminator — switch on that to
pick a template. Never switch on `subject`: it is default English copy that a
localized site is expected to throw away.

| `kind`           | Better Auth option                            | Goes to               |
| ---------------- | --------------------------------------------- | --------------------- |
| `verify-email`   | `emailVerification.sendVerificationEmail`      | the new signup        |
| `reset-password` | `emailAndPassword.sendResetPassword`           | the account address   |
| `change-email`   | `user.changeEmail.sendChangeEmailConfirmation` | the **current** address |

Each message also carries `user` (`id` for a locale/preferences lookup, `name`
to personalize), `token`, and the originating `request` — whose `Accept-Language`
is the only locale signal available for a signup verification, before the user
has any stored preference.

**Render a real template.** Verification, reset and change-email are the first
mail a user ever gets from you; a bare `<a href=url>url</a>` reads as phishing
and trains people to distrust your domain. Take the
[`registry`](https://github.com/ingram-technologies/registry) email components
(`shadcn add email-verification email-password-reset`), which accept `heading` /
`body` / `ctaLabel` / `preview` overrides so you can pass translated copy, or
write your own. Send auth links from the default `notifications` local part
(`fromAddress("Example")`), **not** `no-reply`: this is the mail users are most
likely to reply to, and dropping that reply is hostile. See
[transactional-email.md](../../docs/transactional-email.md).

**Spread all three in; do not hand-write them.** `betterAuth()` takes its
options through a generic, which switches **off** excess-property checking on
that object literal. A callback under a wrong-but-plausible name compiles
perfectly and then never fires:

```ts
user: {
	changeEmail: {
		enabled: true,
		// WRONG NAME. No type error — and no email, ever. The real option is
		// `sendChangeEmailConfirmation`.
		sendChangeEmailVerification: async ({ user, url }) => { /* dead code */ },
	},
},
```

That is not hypothetical — it shipped, and the failure is silent in both
directions: Better Auth falls through to sending the *verification* mail to the
**new** address instead, so the current address is never told its account is
moving. `makeEmailSenders` exists to keep you off that path; `options.ts` pins
all three names to the real Better Auth option types, so an upstream rename
fails nk-auth's build rather than quietly disabling your mail.

## Sign-up address policy

Every site that opens accounts by email installs `signupEmailPolicy()`. It
refuses reserved names that can never receive mail (`example.org`, `*.test`,
`*.invalid`) and disposable domains (the community
[disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains)
list) on `/sign-up/email` and `/change-email` with a `400` whose message says
why. A throwaway inbox makes every per-account limit (a trial credit, a quota, a
ban) free to reset.

```ts
import { signupEmailPolicy } from "@ingram-tech/nk-auth/signup-email";

betterAuth({
	plugins: [signupEmailPolicy({ gmailViaGoogle: true })],
});
```

`gmailViaGoogle` also refuses Gmail password sign-ups, so Gmail accounts come
through Google, which returns the canonical address and lands every `+`/dot
variant on one user. Set it only where sign-up offers Google.

The hook runs on server-side `auth.api.signUpEmail` calls too, so an API sign-up
that provisions through Better Auth is covered without a second check. For a
message before the request, call `passwordSignupRefusal(email)` or
`disposableEmailRefusal(email)` directly.

## Sign-up bot check

`signupBotCheck({ check })` refuses an HTTP sign-up (`/sign-up/email`) that a
bot check flags, with a `403`. Scripted sign-ups call the endpoint directly; a
browser on the site's sign-up page carries the signal an invisible check reads.
Pass nk-forms' Vercel BotID wrapper:

```ts
import { checkBot } from "@ingram-tech/nk-forms";
import { signupBotCheck } from "@ingram-tech/nk-auth/signup-bot";

betterAuth({ plugins: [signupBotCheck({ check: checkBot })] });
```

Protect the same path on the client, or every real sign-up reads as a bot:

```ts
// instrumentation-client.ts
initBotId({ protect: [{ path: "/auth/sign-up/email", method: "POST" }] });
```

Server-side `auth.api.signUpEmail` calls are not checked: they carry no browser
signal, and a form handler or API sign-up guards itself. `checkBot` lets
everything through off Vercel and when `botid` is missing, so confirm a scripted
sign-up gets the `403` once deployed.

## 3. Query data with RLS intact

Data access lives in [`@ingram-tech/nk-db`](../nk-db), not here. Query over the
direct `pg` connection and wrap reads/writes in `withRls` / `withRlsTransaction`,
which set `request.jwt.claims` + `SET LOCAL ROLE` per transaction from the Better
Auth session — so `auth.uid()` policies fire unchanged, with no JWT minting and
no REST proxy. See its README for the pattern. Pass `user.id` as it comes from
the helpers: a public `usr_…` is decoded to the uuid before it reaches the
claims GUC, so a policy's `auth.uid()` still compares to a `uuid` column.

## 4. Client

Assemble the client in a `"use client"` module (plugin inference is preserved
here too):

```tsx
"use client";
import { authBasePath, createAuthClient, jwtClient } from "@ingram-tech/nk-auth/client";
// Only with the optional `@better-auth/passkey` peer installed; `./client`
// itself never imports it, so a site without passkeys builds.
import { passkeyClient } from "@ingram-tech/nk-auth/client/passkey";

export const authClient = createAuthClient({
	baseURL: process.env.NEXT_PUBLIC_SITE_URL ?? "",
	basePath: authBasePath, // matches the server: /auth
	plugins: [jwtClient(), passkeyClient()],
});
// authClient.signIn.email(...), signIn.social(...), useSession(), passkey.*
```

## 5. Gate routes (without the redirect loop)

Two layers, **one rule that keeps them from fighting**: only the *validated*
layer may redirect a request *away from* the sign-in page.

The validated layer (server helpers) — bind once to your instance:

```ts
// lib/auth/session.ts
import { createAuthHelpers } from "@ingram-tech/nk-auth/server";
import { auth } from "@/lib/auth";

export const {
	getSession,
	getUser,
	requireSession,
	requireUser,
	redirectIfAuthenticated,
	getLinkedProviders, // providerIds linked to the current user
	hasCredentialAccount, // does the current user have an email/password login?
} = createAuthHelpers(auth, {
	// Session ids in public form (`usr_…`, `org_…`), the same form `idColumn`
	// reads return, so `row.organization_id === session.activeOrganizationId`
	// holds. Omit on a site with no public id form.
	ids: { user: ids.user, organization: ids.organization },
});
```

With `ids`, every read through the helpers presents `user.id`,
`session.userId` and `session.activeOrganizationId` as public ids; Better Auth
itself keeps working on raw uuids underneath, and anything read directly from
`auth.api.*` is raw — the same rule as raw SQL vs `idColumn`. Pass the same
helper to `backendJwtOptions({ audience, ids: { user } })` and the backend
JWT's `sub` (and payload `id`) is the public id too. RLS needs nothing: nk-db's
`withRls*` decode a prefixed `sub` before it reaches `request.jwt.claims`, so
`auth.uid()` policies hold either way.

`user` and `organization` always use the shared prefixes `usr` and `org`
(`SHARED_ID_PREFIXES` from `@ingram-tech/nk-db/id`); `createIdRegistry` throws
on any other. The browser sees Better Auth's own responses, so add the
`publicSessionIds` plugin too, or `authClient.useSession()` returns raw uuids
while the server helpers return public ones:

```ts
import { publicSessionIds } from "@ingram-tech/nk-auth";

plugins: [publicSessionIds({ ids: { user: ids.user, organization: ids.organization } })],
```

It rewrites every user and organization id in the HTTP body of every Better
Auth endpoint (core and first-party plugins) that answers with a session or a
user: every sign-in and sign-up (`/sign-in/email`, `/sign-in/social` with an
`idToken`, `/sign-in/email-otp`, `/sign-in/username`, `/sign-in/phone-number`,
`/sign-in/anonymous`, `/sign-up/email`), `/get-session`, `/update-session`,
`/list-sessions`, `/verify-email`, `/change-password`, `/magic-link/verify`,
`/email-otp/verify-email`, `/phone-number/verify`, `/one-tap/callback`,
`/one-time-token/verify`, `/siwe/verify`, the two-factor `verify-*`
endpoints, `/multi-session/list-device-sessions` and `/set-active`, the
passkey endpoints, the admin plugin's user and session endpoints,
`/list-accounts` (a credential account's `accountId` is the user id, so it is
rewritten too) and, with `ids.organization`, every `/organization/*` endpoint
(`user.id`, `session.userId`, `session.impersonatedBy`,
`activeOrganizationId`, `lastActiveOrganizationId`, an organization's `id`, a
member's `userId` / `organizationId`, an invitation's `inviterId`). The
`userId` of `/get-access-token`, `/refresh-token`, `/account-info` and the
admin endpoints (`id` on `/admin/get-user`), and an `/organization/*`
request's `organizationId` and `userId` (body or query, so
`setActive({ organizationId })`), must be public ids: they are decoded before
Better Auth sees them, and a raw uuid is refused with a 400. So none of these endpoints needs `disabledPaths` to keep raw ids
off the wire. Member, invitation, team, session, account and passkey ids stay
raw both ways; they are Better Auth's own and no registry names them.
`auth.api.*` calls, the adapter and cookies stay raw.

A server-side `auth.api.*` call bypasses the plugin and returns raw uuids.
Pass its result through `publicAuthIds` (from `@ingram-tech/nk-auth` or
`./server`), the same field-name rewrite the plugin applies to HTTP bodies,
rather than encoding ids by hand:

```ts
import { publicAuthIds } from "@ingram-tech/nk-auth";

const sessionIds = { user: ids.user, organization: ids.organization };
// The value is an organization (or a list of them): say so, so its `id` is encoded.
const org = publicAuthIds(
	await auth.api.getFullOrganization({ headers }),
	sessionIds,
	{ entity: "organization" },
);
// Members, invitations, sessions: ids are found by field name alone.
const { members } = publicAuthIds(await auth.api.listMembers({ headers }), sessionIds);
```

Without `entity`, a top-level `id` is left alone (it may be a member's or an
invitation's); pass `entity: "user"` for a bare user object. It is pure and
idempotent, and `nextkit/no-id-codec-in-app-code` does not flag it.

The other direction, a public id going into `auth.api.*` or the adapter, goes
through `authUserId` / `authOrganizationId` rather than `ids.user.decode(…)`
(which the lint rule flags). They take the site's registry (or a
`SessionIds`) and throw on anything but that entity's public id, a raw uuid
included:

```ts
import { authUserId } from "@ingram-tech/nk-auth/server";

const user = await requireUser(); // user.id is "usr_…"
const { accessToken } = await auth.api.getAccessToken({
	body: { accountId, userId: authUserId(user.id, ids) },
});
```

Tokens minted by the MCP authorization server (`@better-auth/oauth-provider`)
carry a raw-uuid `sub`, and that stays: the provider treats `sub` as a
reserved claim (custom-claim hooks cannot set it) and reads it back as a
Better Auth user id at `/userinfo`, introspection and back-channel logout. To
an OAuth client `sub` is an opaque issuer-scoped string; where the site's
resource server reads it, skin it with `publicUserId(sub, ids)` (idempotent).
`verifyBackendJwt` never reads `sub` (pass it `ids: { user }` to get `sub` and
`id` back in public form), and `withRls*` decodes a public `sub` and passes a
raw one through.

```tsx
// src/app/dashboard/page.tsx — gate a protected page (validated, DB-backed).
import { requireUser } from "@/lib/auth/session";
export default async function Dashboard() {
	// -> /login?next=/dashboard when signed out (and ?stale=1 when the cookie is
	// present-but-invalid, so middleware clears it). next/stale are automatic.
	const user = await requireUser();
	return <main>Hi {user.email}</main>;
}

// src/app/login/page.tsx — gate the sign-in page HERE, never in middleware. Honor
// `next` so sign-in returns the user to where they were headed.
import { redirectIfAuthenticated } from "@/lib/auth/session";
import { safeNext } from "@ingram-tech/nk-auth/redirect";
import { LoginForm } from "./login-form";
export default async function Login({
	searchParams,
}: {
	searchParams: Promise<{ next?: string }>;
}) {
	const next = safeNext((await searchParams).next, { exclude: ["/login"] }) ?? "/dashboard";
	await redirectIfAuthenticated(next); // validated: a stale cookie resolves to
	return <LoginForm next={next} />; // "signed out" and falls through to the form
}
```

The optimistic layer (middleware) is a fast edge short-circuit on cookie
*presence*. It can save a render for users with no cookie at all — but it must
never decide the sign-in page, because a present-but-invalid cookie there is
exactly what loops. `createAuthMiddleware` enforces that **at construction**: it
throws if you try to protect or front-door the sign-in path.

```ts
// middleware.ts
import { createAuthMiddleware } from "@ingram-tech/nk-auth/middleware";

export const middleware = createAuthMiddleware({
	protectedPaths: ["/dashboard", "/memory"], // cookie-less -> signInPath
	signInPath: "/login",
	frontDoorPaths: ["/"], // optional: cookie-bearing "/" -> signedInRedirect
	signedInRedirect: "/dashboard",
});

export const config = {
	matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.svg).*)"],
};
```

Why the split: middleware runs before render and can't afford a DB lookup, so it
can only trust the cookie *exists*. The server helpers hit `auth.api.getSession`
and check the session *contents* (once per request — the read is memoized with
React `cache()`). When those disagree (revoked session, rotated
secret, wiped DB) the validated layer wins and parks the user on `/login` — and
because middleware refuses to bounce `/login`, the form renders instead of
ping-ponging.

**Self-heal.** A bad session doesn't strand the user. The guard redirects to
`/login?next=<where they were>&stale=1`; middleware (the only pre-render place
that can touch cookies) deletes the dead Better Auth cookies on the `stale`
marker and bounces to a clean `/login?next=…`; signing in returns them to
`next`. `next` for the cookie-less case is filled in by middleware directly; for
the cookie-present case the guard reads it from the `x-nk-auth-path` header
middleware injects.

**Session lifetime.** Better Auth refreshes a session on read (at most once
per `session.updateAge`), moving the row's `expiresAt` and re-issuing the cookie
with a fresh max-age. A server component cannot set cookies, so the server
helpers read with `disableRefresh`: refreshing there would extend the row while
the cookie still dies on its sign-in max-age. The proxy can set cookies, so it
renews: give `createAuthMiddleware` the instance, or a loader so the proxy only
builds it when a session needs renewing:

```ts
export const proxy = createAuthMiddleware({
	protectedPaths: ["/app"],
	auth: () => import("@/lib/auth").then((m) => m.auth),
});
```

A custom proxy calls `await renewSession(request, response, auth)` on the
response it returns. It costs one `/get-session` read per browser per
`updateAge` (a marker cookie skips the rest). Without either, every sign-in ends
`session.expiresIn` after it began however active the person is, and `nk doctor`
fails the site. To still end a sign-in eventually, add
`sessionLifetime({ maxAge })` to the instance's `plugins`: refreshes are clamped
to `createdAt + maxAge`.

**Your own proxy.** An app that composes its own proxy (locale routing, tenant
pinning, …) keeps validated gating from the server helpers, but the guards can
only preserve `next` if something sets that header. Both halves of the
middleware are exported on their own so a custom proxy adopts them without the
optimistic gate; outside production the guards warn once when the header is
missing, and `nk doctor` flags the shape.

```ts
// proxy.ts — a site with its own proxy
import { clearStaleSession, withAuthPathHeader } from "@ingram-tech/nk-auth/middleware";
import { localeProxy } from "@ingram-tech/nk-i18n/next";

export function proxy(request: NextRequest) {
	const stale = clearStaleSession(request, { signInPath: "/login" });
	if (stale) return stale; // dead cookie cleared, `next` kept
	const requestHeaders = new Headers(request.headers);
	withAuthPathHeader(request, requestHeaders); // guards can now build `next`
	return localeProxy(routing, request, { requestHeaders });
}
```

(`createAuthMiddleware`'s middleware takes the same `{ requestHeaders }` option
when you want the gate too.)

**Your own guard.** A wrapper that layers something over `getUser()` (a profile
lookup, say) redirects to `await signInTarget()`, the same URL `requireUser`
would have used, with `next` and `stale` filled in:

```ts
const { getUser, signInTarget } = createAuthHelpers(auth);
export async function requireProfile() {
	const user = await getUser();
	if (!user) redirect(await signInTarget());
	return loadProfile(user.id);
}
```

**Your own param.** Both `createAuthHelpers` and `createAuthMiddleware` take
`nextParam` (default `next`) and `isSafeNext` (default `safeNext`, internal
paths only). A site that already ships `?redirectTo=` with a trusted-origin
allow-list passes `{ nextParam: "redirectTo", isSafeNext: isTrustedRedirect }`
to both, and its sign-in page keeps validating with the same function. Whatever
`isSafeNext` admits is where sign-in will send the user, so keep it as strict as
`safeNext` on everything except the origins you own.

## 6. Passwords: change, set, and reset

nk-auth owns the reset **sender** (`makeEmailSenders.sendResetPassword`, §2) and
closes the loop so your app never touches Better Auth's `account` table or
endpoint names directly. Three pieces:

**Detect what login the user has.** A social-only account (Google, …) has no
password credential until it sets one. `hasCredentialAccount()` drives the
"Change password" vs "Set password" choice on a security page; reach for
`getLinkedProviders()` when you need the full list.

```tsx
// src/app/settings/security/page.tsx (server component)
import { hasCredentialAccount } from "@/lib/auth/session";
export default async function Security() {
	return (await hasCredentialAccount()) ? <ChangePassword /> : <SetPassword />;
}
```

**Set a password without a current one.** A social-only user has no current
password to verify, so the re-auth is an emailed reset link — clicking it proves
account ownership. Send it server-side, from a session-gated route or server
action, to the session's own address; there is no separate "set password"
endpoint:

```ts
"use server";
const user = await requireUser();
await auth.api.requestPasswordReset({
	body: { email: user.email, redirectTo: "/reset-password" }, // your token-consumer page (below)
});
```

**Close the raw endpoints the forms wrap.** A site that serves sign-up and
forgot-password through `@ingram-tech/nk-forms` passes
`disabledPaths: [...FORM_GATED_AUTH_PATHS]` to `betterAuth()`. Otherwise
`POST /auth/sign-up/email`, `/auth/request-password-reset` and
`/auth/send-verification-email` skip the bot gate and the per-address limits,
and anyone can loop them at a victim's inbox. The forms keep working:
`disabledPaths` gates HTTP only, not `auth.api.*`. That is also why the
set-password link above is sent server-side, not through `authClient`.

**A reset ends delegated access.** A reset is how someone takes an account
back, so whatever the previous holder of the password could still use goes with
it. The `revokeOnPasswordReset()` plugin (in `plugins`; `mcpAuthServer` already
includes it) does, on core `/reset-password` and `/email-otp/reset-password`:

- **sessions**: `emailAndPassword.revokeSessionsOnPasswordReset` defaults to
  `true` (Better Auth's default is `false`). Set it to `false` to opt out; a
  value the site sets always wins. Every session ends, the browser that followed
  the link included, so the reset page sends the person to sign in.
- **OAuth grants** the site issued as an authorization server (`./mcp`): the
  user's `oauthConsent` rows are deleted and their `oauthAccessToken` /
  `oauthRefreshToken` rows marked `revoked`. Only after the reset succeeded; a
  site without the oauth-provider plugin skips this.

**Add your own revocations in `emailAndPassword.onPasswordReset`.** nk-auth never
sets that option, so nothing it ships competes with yours: Better Auth calls it on
the same resets, before nk-auth's revocations. Put there what only the site
knows about (messaging channels, devices, tokens in its own tables):

```ts
emailAndPassword: {
	enabled: true,
	sendResetPassword: email.sendResetPassword,
	onPasswordReset: async ({ user }) => {
		await revokeMessagingChannels(user.id); // the site's own delegated access
	},
},
```

User API keys (`./api-keys`) are not revoked: they are an integration's
credential, managed from the site's settings.

Better Auth's reset endpoint **creates** the credential when the user has none,
so the same flow both resets a forgotten password and sets a first one. That
guarantee is pinned by `reset-password.test.ts` against a real instance, so a
Better Auth upgrade can't silently break the set-password path.

**Consume the token.** The email link lands on your page with `?token=` (or
`?error=INVALID_TOKEN`). `useResetPassword` is the headless state machine —
invalid-token, submitting, success, and policy validation (length + match) —
against the shared `passwordSchema` bounds. You bring the shell:

```tsx
"use client";
import { useResetPassword } from "@ingram-tech/nk-auth/client";
import { authClient } from "@/lib/auth/client";

export function ResetPasswordForm({ token }: { token: string | null }) {
	const { status, error, submit } = useResetPassword(authClient, { token });
	if (status === "invalid") return <p>This link is invalid or has expired.</p>;
	if (status === "success") return <p>Password set. You can now sign in.</p>;
	// <form onSubmit={() => submit(newPassword, confirm)}>; render `error.code`
	// (stable, for i18n) or `error.message` (English fallback).
}
```

Policy constants live at `@ingram-tech/nk-auth/password` (pure, importable from
both ends): `DEFAULT_MIN_PASSWORD_LENGTH` / `DEFAULT_MAX_PASSWORD_LENGTH`,
`passwordSchema()`, and `validateNewPassword()`. Pass your resolved bounds to
`useResetPassword({ token, minLength, maxLength })` if you override Better Auth's
defaults, so the form and the server never drift.

**`.well-known/change-password`.** Add the [W3C well-known
redirect](https://w3c.github.io/webappsec-change-password-url/) so password
managers that flag a weak or leaked password deep-link straight to your
security page:

```ts
// src/app/.well-known/change-password/route.ts
import { changePasswordRedirect } from "@ingram-tech/nk-auth/well-known";

export const GET = changePasswordRedirect("/settings/security");
```

## 7. Password managers, passkeys and 2FA

Password managers (iCloud Keychain, Google Password Manager, 1Password,
Bitwarden) read standard markup and standard URLs. Get those right and they fill
the sign-in form, offer saved passkeys, and store the 2FA code with no
site-specific integration.

**Sign-in fields.** Every input has an `id`, a `name`, a `<label>` and an
`autocomplete`: `email` or `username` for the identifier,
`current-password` / `new-password` for passwords, `one-time-code` (with
`inputMode="numeric"`) for a 2FA or emailed code. A new-password field sits
in a form that also has the username, so the manager saves the pair.

**Passkeys in the autofill dropdown.** With `passkeyClient()` (from
`@ingram-tech/nk-auth/client/passkey`), offer passkeys
where the user already looks, instead of a separate button:

```tsx
"use client";
import { PASSKEY_AUTOFILL_EMAIL, usePasskeyAutofill } from "@ingram-tech/nk-auth/client";

usePasskeyAutofill(authClient, {
	rpId: "example.com", // the passkey plugin's rpID; skipped on other hosts
	onSignIn: () => router.push(next),
});

<input id="email" name="email" type="email" autoComplete={PASSKEY_AUTOFILL_EMAIL} />
```

The `webauthn` token in `autocomplete` is what surfaces the armed request;
leave it out and nothing appears. Previews and localhost are a different
origin from the passkey's `rpID`, so the hook does not arm there.

**Passkey endpoints.** Tell password managers where users add a passkey:

```ts
// src/app/.well-known/passkey-endpoints/route.ts
import { passkeyEndpoints } from "@ingram-tech/nk-auth/well-known";

export const GET = passkeyEndpoints({ enroll: "/settings/security" });
```

**Authenticator enrolment.** `twoFactor.enable` returns a `totpURI`. Showing it
as text is not enough: phones scan a QR code, a password manager on the same
device opens the `otpauth://` link, and manual entry needs the bare key.
`totpEnrollment` gives all three:

```tsx
const { qr, uri, secretGroups } = totpEnrollment(data.totpURI);

<svg viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img" aria-label="QR code">
	<rect width={qr.size} height={qr.size} fill="#fff" />
	<path d={qr.path} fill="#000" />
</svg>
<a href={uri}>Open in your authenticator</a>
<code>{secretGroups.join(" ")}</code>
```

Keep the QR dark on light; inverted codes fail on many scanners. The code
input that confirms enrolment uses `autocomplete="one-time-code"`.

**Passkey names.** `passkey.addPasskey({ name })` takes a label; without one
every row in the list reads the same. Show `createdAt` at least.

## Migrating bcrypt passwords to scrypt

`bcryptPassword` is **legacy support only** (see its `@deprecated` note). It
exists so apps whose `account.password` hashes are bcrypt keep verifying:
that is all nk-auth ships for the bcrypt case.

The path to move fully onto scrypt is a **dual-format verifier**, wired in your
app (nk-auth does not ship it). Better Auth's default hasher is scrypt
(`<salt-hex>:<key-hex>`) and bcrypt hashes are trivially distinguishable (they
start with `$2a$`/`$2b$`/`$2y$`), so override only
`emailAndPassword.password.verify` to branch on `hash.startsWith("$2")` →
bcrypt compare, else Better Auth's scrypt verify. Old hashes keep working; every
new signup, password change, and reset writes scrypt. Better Auth has no
rehash-on-login and no "must reset" gate, so bcrypt hashes only upgrade when the
user resets — or via a sign-in wrapper that persists a re-hash with
`internalAdapter.updatePassword`.
