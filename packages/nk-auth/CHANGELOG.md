# @ingram-tech/nk-auth

## 0.40.0

### Minor Changes

- Add `signupBotCheck({ check })` (`@ingram-tech/nk-auth/signup-bot`): refuses
  an HTTP sign-up a bot check (nk-forms' `checkBot`, Vercel BotID) flags, with a
  403. Server-side `auth.api.signUpEmail` calls are not checked.

## 0.39.0

### Minor Changes

- `signupEmailPolicy()` also refuses reserved domains that can never receive
  mail: `example.com`/`.net`/`.org` and the `.example`, `.invalid`, `.local`,
  `.localhost` and `.test` TLDs.

## 0.38.0

### Minor Changes

- Add `signupEmailPolicy()` (`@ingram-tech/nk-auth/signup-email`): refuses
  disposable email domains on sign-up and email change, optionally sends Gmail
  through Google. Server-side `auth.api.signUpEmail` calls are covered too.

## 0.37.0

### Minor Changes

- f96bcc2: `defineConnectFlow`'s callback returns the flow's `data` on `denied`,
  `provider_error` and `missing_code` as well as on success: `state` is
  verified by then, so a site can land a failed connect back where it
  started.

## 0.36.0

### Minor Changes

- 2e92658: New `@ingram-tech/nk-auth/connect`: connector OAuth, the outbound
  handshake on `/internal/connect/<provider>/{start,callback}`.
  `defineConnectFlow` binds a random `state`, and the data the callback
  needs, to the browser in a cookie signed with `BETTER_AUTH_SECRET`,
  httpOnly and path-scoped; `callback` checks `state` against it before
  trusting any provider error and returns the code and data or a typed
  reason (`invalid_state`, `denied`, `provider_error`, `missing_code`);
  `redirect` and `clear` end the flow. `createPkce` mints an S256 pair.
  The nk-dev guide points connect routes at it.

## 0.35.0

### Minor Changes

- 2e8b322: A password reset ends delegated access. The new `revokeOnPasswordReset()`
  plugin, included in `mcpAuthServer`, defaults
  `emailAndPassword.revokeSessionsOnPasswordReset` to true (a value the site
  sets wins) and, after a successful `/reset-password` or
  `/email-otp/reset-password`, deletes the user's OAuth consents and marks
  their OAuth access and refresh tokens revoked. nk-auth never sets
  `onPasswordReset`, so a site's own revocations there keep running alongside.
  A site that does not use `mcpAuthServer` adds `revokeOnPasswordReset()` to
  `plugins`.

### Patch Changes

- 3ed665d: New oxlint rule `nextkit/no-hand-rolled-redirect-check`, on as an error in
  the shared config. It flags the local-path check sites write for `?next=` /
  `?redirectTo=`: `X.startsWith("/")` and `X.startsWith("//")` on the same
  expression in one function with exactly one of them negated (any order,
  the De Morgan form, or split across two guards), and a regex literal
  starting `^\/(?!\/)`. That check lets `/\evil.com` and control-character
  forms through; the message points to `safeNext` from
  `@ingram-tech/nk-auth/redirect`. A site that has one fails `nk lint` until
  it switches. The agent guide now names the rule and nk-auth's password
  reset revocation.

## 0.34.0

### Minor Changes

- 78322e7: `safeNext` moves to a zero-`next` subpath, `@ingram-tech/nk-auth/redirect`, so
  client sign-in forms can import it, and takes `{ exclude }` path prefixes to
  refuse (the sign-in surface, so a redirect cannot loop). `./server` still
  re-exports it. Validate every redirect target read from a request with it
  instead of a hand-rolled `startsWith("/")` check, which misses `/\evil.com`.

## 0.33.0

### Minor Changes

- ce99419: Better Auth 1.7.31: `better-auth` and every `@better-auth/*` peer are pinned to
  exactly `1.7.31`. 1.7.30-1.7.31 change no Postgres table, so there is no chain
  delta and no migration to run first; a site bumps nk-auth and sets its pins to
  `1.7.31` (`nk doctor` fails until it does). New RS256/PS256 JWT keys now default
  to 3072-bit moduli; existing keys keep working.

### Patch Changes

- b17cde8: Raise runtime dependency floors to their latest compatible releases: `@hono/swagger-ui` 0.6.3, `jose` 6.3.1, `stripe` 23.4.0, `@vercel/functions` 3.13.0, `intl-messageformat` 12.2.2.
- Updated dependencies [b17cde8]
- Updated dependencies [35d70fa]
  - @ingram-tech/nk-db@2.9.1

## 0.32.0

### Minor Changes

- de69888: `readApiKey` no longer reads the key's user: one round trip fewer per keyed request (three: the plugin's select by key hash and its two updates of the key row). **Breaking:** `ApiKeyIdentity.email` is gone; a site that needs the email looks it up from `userId`. The key row cascades with its user, so a valid key's user exists.

## 0.31.0

### Minor Changes

- c7c26f1: API keys for external systems: `apiKeys({ prefix })` and `readApiKey(auth, headers, { prefix })` from `@ingram-tech/nk-auth/api-keys`, on `@better-auth/api-key` (a new optional peer, pinned 1.7.29). A key belongs to a user, is hashed at rest, and is never accepted as a session: `readApiKey` resolves `Authorization: Bearer <prefix>...` to `absent`, `invalid` (with the plugin's code) or `valid` with the key's user, `metadata` and `permissions`, for the site to scope by. The `apikey` table ships in the chain as `0006_api_key` (uuid ids, `referenceId` a foreign key to `"user"(id)`, deny-all RLS): run `db:migrate` before deploying this version.

## 0.30.0

### Minor Changes

- 2ce38e9: Better Auth 1.7.29: `better-auth` and every `@better-auth/*` peer are pinned to
  exactly `1.7.29`. 1.7.16-1.7.29 change no table, so there is no chain delta and
  no migration to run first; a site bumps nk-auth and sets its pins to `1.7.29`
  (`nk doctor` fails until it does).

### Patch Changes

- Updated dependencies [2ce38e9]
  - @ingram-tech/nk-db@2.6.3

## 0.29.0

### Minor Changes

- 24f681a: `FORM_GATED_AUTH_PATHS`: the Better Auth endpoints a site serves through nk-forms (sign-up, password reset request, verification resend). Pass them as `disabledPaths` so the raw HTTP routes cannot bypass the bot gate and per-address limits; server-side `auth.api.*` calls keep working. The README now sends the set-password link server-side to the session's own address.

## 0.28.0

### Minor Changes

- 31edf04: The auth chain's entity ids are `uuid`, and `publicSessionIds` covers every session-returning endpoint.
  
  - **New migration `0005_uuid_ids`.** Every id and id-referencing column the chain created moves from `text` to `uuid` with a `uuidv7()` default (PostgreSQL 18): `user.id`, `session.id` / `userId`, `account.id` / `userId`, `verification.id`, `jwks.id`, `passkey.id` / `userId`, and the `oauth*` tables' `id`, `userId`, `sessionId` and `refreshId`. Provider subjects (`account.accountId`), `passkey.credentialID`, verification identifiers, tokens and OAuth client ids stay `text`. Any column of a site's own tables holding a foreign key to a converted column is converted with it (transitively), its foreign key re-created from its own definition. Before changing anything it refuses, naming each `table.column` and row count, if a value is not a uuid, or if a view, rule, policy or trigger depends on one of those columns. Row and value counts are asserted after the rewrite; it all runs in one transaction.
  - **Better Auth must let the database mint ids:** `advanced: { database: { generateId: "uuid" } }`, replacing `uuidGenerateId` / `false`. Only that strategy shapes Better Auth's deterministic single-use ids (magic-link / email-OTP account promotion, OAuth client assertions) as uuids. `createAuthHelpers` throws the new `AuthIdStrategyError` on the first session read when the database records the whole chain and the instance says otherwise.
  - `publicSessionIds` now also rewrites `/sign-in/social` (the `idToken` sign-in), `/sign-in/email-otp`, `/sign-in/username`, `/sign-in/phone-number`, `/sign-in/anonymous`, `/update-session`, `/verify-email`, `/change-password`, `/email-otp/verify-email`, `/phone-number/verify`, `/one-tap/callback`, `/one-time-token/verify`, `/siwe/verify`, the two-factor `verify-*` endpoints, the multi-session endpoints and the admin plugin's user and session endpoints (`session.impersonatedBy` included). The admin endpoints take a public `usr_` id (`userId`, or `id` on `/admin/get-user`) and refuse a raw one with a 400.
  
  **Site migration order, on every database the site has:**
  
  1. Bump `@ingram-tech/nk-auth`, set `generateId: "uuid"`, and remove the text-id workarounds: the `userIdColumn` helper (use `idColumn("user")` from `@ingram-tech/nk-db/id/drizzle`), `::uuid` / `::text` casts on user ids, text copies of the user id. A site whose own applied migrations declare `user_id text references "user"(id)` re-baselines those declarations to `uuid` in the same release (edit, `nk migrations --reseal`), because a fresh database now creates `"user".id` as uuid before the site chain runs.
  2. `db:migrate` against the target database: the auth chain first (`nk-pg-migrate --migrations node_modules/@ingram-tech/nk-auth/migrations --table __nkauth_migrations`), then the site chain (`nk-pg-migrate`, or `nk-pg-migrate --baseline` for a site that re-baselined in step 1).
  3. Deploy.
  
  See the README, "Upgrading to uuid ids (0005)".

## 0.27.0

### Minor Changes

- 41c1fde: Public ids on more of Better Auth's surface, a sanctioned id conversion for app code, and a `./client` that builds without the passkey peer.
  
  - `publicSessionIds` now rewrites user ids in `/list-accounts` (a credential account's `accountId` too), `/magic-link/verify` and the passkey endpoints (`/passkey/list-user-passkeys`, `/passkey/update-passkey`, `/passkey/verify-registration`, `/passkey/verify-authentication`). The `userId` of `/get-access-token`, `/refresh-token` and `/account-info` must be a `usr_` id: it is decoded before Better Auth sees it and a raw uuid is a 400. Sites can drop these paths from `disabledPaths`.
  - `authUserId(publicId, ids)` / `authOrganizationId(publicId, ids)` turn a public id into the uuid `auth.api.*` and the adapter take, and `publicUserId(rawId, ids)` goes the other way (an OAuth `sub`). Exported from `./` and `./server`; use them instead of `ids.user.decode(…)` / `ids.user.encode(…)`, which `nextkit/no-id-codec-in-app-code` flags.
  - **Breaking:** `passkeyClient` moved from `@ingram-tech/nk-auth/client` to `@ingram-tech/nk-auth/client/passkey`, so `./client` no longer imports the optional `@better-auth/passkey` peer. Passkey sites change one import:
  
    ```diff
    -import { passkeyClient } from "@ingram-tech/nk-auth/client";
    +import { passkeyClient } from "@ingram-tech/nk-auth/client/passkey";
    ```

### Patch Changes

- Updated dependencies [b30b9af]
  - @ingram-tech/nk-db@2.6.1

## 0.26.1

### Patch Changes

- e6ed1fe: `lastActiveOrganizationHooks`: `session.create.before` now reads through Better Auth's adapter, joining the transaction it runs in, instead of a second pool connection. Sign-up no longer deadlocks on a one-connection pool or on PGlite.
- Updated dependencies [e6ed1fe]
  - @ingram-tech/nk-db@2.6.0

## 0.26.0

### Minor Changes

- bac89b6: Pieces that make sign-in work with password managers: `usePasskeyAutofill` and `PASSKEY_AUTOFILL_EMAIL` for passkeys in the autofill dropdown, `totpEnrollment` (QR path, `otpauth://` link, grouped key) for 2FA setup, and `passkeyEndpoints` / `changePasswordRedirect` route handlers at `./well-known`.

## 0.25.0

### Minor Changes

- 62bdaab: `publicAuthIds(value, ids, { entity? })` converts a server-side `auth.api.*` result (organization, member list, invitation, session) to public user and organization ids with the same field-name rewrite the `publicSessionIds` plugin applies to HTTP bodies. Pass `entity: "organization"` (or `"user"`) when the top-level value is that entity, so its `id` is encoded too. Exported from the root and `./server`; `encodeSessionIds` now delegates to it.

## 0.24.0

### Minor Changes

- 0f706cb: `publicSessionIds` now covers the organization plugin: every `/organization/*` response carries public user and organization ids, and an `/organization/*` request's `organizationId` / `userId` must be a public id (a raw uuid is refused with a 400). `/list-sessions` and `user.lastActiveOrganizationId` are rewritten too. Sites calling `authClient.organization.*` with raw ids must pass the public ones.

## 0.23.0

### Minor Changes

- d99d2f8: New `publicSessionIds({ ids })` Better Auth plugin (from `@ingram-tech/nk-auth`): rewrites `user.id`, `session.userId` and `session.activeOrganizationId` to public form in the HTTP bodies of `/get-session`, `/sign-in/email` and `/sign-up/email`, so `authClient.useSession()` agrees with `createAuthHelpers({ ids })`. `auth.api.*` calls, the adapter, cookies and request inputs stay raw. `encodeSessionIds` and `SessionIds` are now also exported from the root entry (still from `./server`).
  
  `verifyBackendJwt` takes an optional `ids: { user }` that returns a raw-uuid `sub` (and payload `id`) in public form, so tokens minted before a site opted in read like new ones. Without it, claims are returned exactly as signed, as before.

### Patch Changes

- Updated dependencies [d99d2f8]
  - @ingram-tech/nk-db@2.5.0

## 0.22.1

### Patch Changes

- 91cff78: `renewSession` and `createAuthMiddleware({ auth })` accept any real Better Auth instance. 0.22.0 typed the config fields it reads as all-optional objects, which TypeScript rejects for a config whose `session` or `advanced` shares none of them.

## 0.22.0

### Minor Changes

- e35d06e: Sessions are kept alive from the proxy. `renewSession(request, response, auth)` (and `createAuthMiddleware({ …, auth })`) asks Better Auth's `/get-session` once per browser per `updateAge` and forwards the refreshed cookie, so an active person is never signed out on a fixed timer. Server reads still never refresh (they cannot set the cookie), and no client component is needed. `nk doctor` fails a site that binds `createAuthHelpers` and renews nowhere: every one of its sign-ins ends `session.expiresIn` after it began.

## 0.21.0

### Minor Changes

- 946c3d1: Better Auth 1.7.15, and the site as an MCP authorization server.
  
  - `0004_oauth_provider` ships the `@better-auth/oauth-provider` tables to every site. Where it finds the 1.6 `mcp` / `oidcProvider` plugin's tables it drops them: every client connected through the old plugin signs in once more. Run `db:migrate` before deploying.
  - `@ingram-tech/nk-auth/mcp`: `mcpAuthServer` (`@better-auth/mcp` plus Client ID Metadata Documents, unauthenticated dynamic registration, and loopback clients registered as native) and `mcpDiscovery`, the origin-root discovery handlers an issuer at `/auth` needs.
  - `better-auth`, `@better-auth/passkey`, and the new optional peers `@better-auth/mcp`, `@better-auth/oauth-provider` and `@better-auth/cimd` are pinned to 1.7.15.

## 0.20.0

### Minor Changes

- 7d18778: Better Auth 1.7.14: `better-auth` and `@better-auth/passkey` are pinned to
  exactly `1.7.14` in `peerDependencies`. 1.7.8-1.7.14 change no table, so
  there is no chain delta and no migration to run first; a site bumps nk-auth
  and sets both pins to `1.7.14` (`nk doctor` fails until it does). The range
  carries fixes worth having: a password reset or change no longer keeps the
  new password when revoking the other sessions fails, and the JWT plugin
  verifies with the stored key's algorithm rather than the token header's.
  1.7.13 also stops listing type-only exports as values, so a site that
  value-imports a Better Auth type now fails type-check instead of at runtime.

## 0.19.5

### Patch Changes

- b64e652: The per-request auth-chain check no longer reads `migrations/` from disk. Inside
  a Next server bundle `require.resolve` becomes a numeric module id, so on a site
  that records the chain, every `getSession()` threw `The "path" argument must be
  of type string. Received type number`. The check now carries the shipped chain
  in code (`SHIPPED_AUTH_CHAIN`, tags and hashes, test-guarded against
  `migrations/`) and compares it with the recorded hashes. `assertAuthChainApplied`
  is unchanged for scripts and health checks.

## 0.19.4

### Patch Changes

- e641d0a: The auth-chain check no longer fails every session read when the auth database
  role cannot access the `drizzle` schema. It looked the journal up with
  `to_regclass`, which raises "permission denied" (instead of returning null) when
  the role lacks USAGE on the schema, so `getSession()` threw on sites with a
  least-privilege auth role. It now reads `pg_catalog`, which every role can
  read, and skips the check when the journal is missing or this role cannot read
  it; such a role could not have applied the chain either.

## 0.19.3

### Patch Changes

- 08fa976: `getSession()` reads the request headers before running the auth-chain check.
  It used to query the database first, so a page that only calls `getSession()`
  (a prerender candidate until something reads the request) hit the database at
  build time and failed the build wherever none is reachable, such as CI. Now
  Next's dynamic bailout happens first and the build never queries the database.

## 0.19.2

### Patch Changes

- 23e1cb7: `passkeyOptionsForBaseUrl` registers the base URL's origin, not the URL as
  given. A `BETTER_AUTH_URL` with a trailing slash or a path (`https://example.com/`,
  `https://example.com/app`) used to become the WebAuthn `origin` verbatim, which
  never equals the bare origin the browser reports, so every passkey ceremony
  failed.
  
  An empty `BETTER_AUTH_SECRET=` line no longer throws outside production: it
  counts as unset and falls back to the dev placeholder, as a missing variable
  already did. Production still requires a non-empty secret.

## 0.19.1

### Patch Changes

- 2992e17: README: document Better Auth 1.7.5+'s pre-endpoint schema check, which the
  1.7.7 pin brings in. Every auth call, `getSession` included, first checks the
  database schema. A site that owns its auth tables in its own chain fails every
  call if a column Better Auth does not write is left NOT NULL (e.g. an
  unrelaxed `account.issuer`). Unit tests that reach a real `getSession` without
  a database now throw, and should mock the session seam.

## 0.19.0

### Minor Changes

- 9743198: Better Auth 1.7.7: `better-auth` and `@better-auth/passkey` are pinned to
  exactly `1.7.7` in `peerDependencies`. 1.7.5–1.7.7 change no table, so there
  is no chain delta and no migration to run first; a site bumps nk-auth and sets
  both pins to `1.7.7` (`nk doctor` fails until it does).

## 0.18.0

### Minor Changes

- 118f62b: Sessions stop expiring `expiresIn` after sign-in regardless of activity.
  `createAuthHelpers` read with Better Auth's refresh on, from server components
  that cannot set cookies: the refresh extended the database row but its new
  cookie was dropped, so the browser's cookie still died on its sign-in max-age.
  The server read now passes `disableRefresh`; a site renews from the browser by
  mounting `authClient.useSession()` in its signed-in shell (README, "Session
  lifetime"). New `sessionLifetime({ maxAge })` plugin clamps every refresh to
  `createdAt + maxAge`, so a sliding session still ends.

## 0.17.1

### Patch Changes

- bcc31ef: The chain check resolves the shipped `migrations/` folder through the package manifest at call time (`authMigrationsFolder()`, replacing the `AUTH_MIGRATIONS_FOLDER` constant 0.17.0 exported for an hour). The constant was built with `new URL("../migrations", import.meta.url)`, which Turbopack treats as an asset to inline and fails a site's `next build` on ("Can't resolve '../migrations'").

## 0.17.0

### Minor Changes

- ceb2ac6: Better Auth 1.7.4, and the guards that keep package and schema together.
  
  - **`0003_better_auth_1_7_3`** relaxes the 1.7 account identity constraint 0002 set: the `(issuer, accountId)` unique index and the NOT NULL on `account.issuer` are dropped. Better Auth 1.7.3 reverted issuer-scoped identity (accounts are keyed on `(providerId, accountId)` again, as in 1.6) and never writes the column, so 0002's constraint rejects every sign-up on 1.7.3+. The delta is safe under 1.7.2 too, so the order is migrate, then deploy. The column stays, nullable and unread; dropping it is a later optional delta.
  - **`better-auth` and `@better-auth/passkey` are pinned to exactly `1.7.4`** in `peerDependencies`. A site pins the same exact version; `nk doctor` (nk-dev 0.17) fails on a differing pin or a range. Every Better Auth bump ships as an nk-auth release with its chain delta, never as a site-level change.
  - **`createAuthHelpers` checks the chain once per process**, on the first session read: when the instance's `database` is a `pg` Pool and the database records the nk-auth chain, a journal behind the installed package throws the new `AuthChainNotAppliedError` naming the missing files, so "deployed before migrating" fails loudly instead of at a customer's sign-in. A site that owns the auth tables in its own baseline (no nk-auth journal) is skipped. `assertAuthChainApplied(pool)` is exported for `instrumentation.ts` or a health check; `chainCheck: false` opts out.
  - The migration test now also lists every column the chain carries that the pinned Better Auth does not model, so a relic cannot accumulate unnoticed.

### Patch Changes

- fed2c3c: Raise dependency floors: zod ^4.6.4, jose ^6.2.12, stripe ^22.6.2,
  intl-messageformat ^11.2.15; nk-dev's toolchain moves to oxlint ^1.82,
  oxfmt ^0.67 and knip ^6.35. No API change.
- a288841: `createAuthMiddleware` detects the session cookie under `sessionCookiePrefix`, not only the default `better-auth` name. An app with its own `advanced.cookiePrefix` previously looped between the gate (no cookie seen) and the server guard (valid session).
- c3554e1: Raise the `react` / `react-dom` peer floors to ^19.3.0 (additive release: ViewTransition, fragment refs, independent transitions). No API change.
- Updated dependencies [fed2c3c]
  - @ingram-tech/nk-db@2.1.3

## 0.16.1

### Patch Changes

- f31a01d: Raise runtime dependency floors: jose ^6.2.11 (nk-auth), stripe ^22.6.1
  (nk-billing). No API change.

## 0.16.0

### Minor Changes

- 592e71d: Ship the Better Auth 1.7 schema delta as `migrations/0002_better_auth_1_7.sql`,
  and require `better-auth` / `@better-auth/passkey` `^1.7.2`.
  
  Until now the chain held only the 1.6 baseline, so a site on better-auth 1.7 ran
  against a schema missing what 1.7 reads and writes: the `account.issuer` column
  it now keys accounts on (`(issuer, accountId)` unique), and the `jwks`
  key-rotation columns (`expiresAt`, `alg`, `crv`). 0002 adds them and backfills
  `issuer` on every pre-1.7 account row with exactly the value 1.7.2 writes for
  that provider (`local:credential`, `https://accounts.google.com`,
  `local:oauth:<providerId>`, …), so returning OAuth users keep their identity. A
  provider whose issuer is per-tenant or discovered at runtime (`microsoft`,
  `cognito`, `paybin`, generic-oauth) cannot be derived: the migration then raises
  naming the `providerId`s and rolls back — set `issuer` on those rows by hand and
  re-run. A site with password + built-in social sign-in has nothing to do beyond
  bumping and running its usual `db:migrate`.
  
  The migration test is now the deploy gate this exists for: it diffs the applied
  chain against `getAuthTables()` of the pinned better-auth, and proves 0002
  against a database seeded at 0001 through the real `nk-pg-migrate` runner.

### Patch Changes

- 4a9783e: Raise runtime dependency floors: zod ^4.5.4 (nk-auth, nk-billing, nk-blog,
  nk-db), jose ^6.2.10 (nk-auth), stripe ^22.6.0 (nk-billing). No API change.
- Updated dependencies [4a9783e]
  - @ingram-tech/nk-db@2.1.2

## 0.15.0

### Minor Changes

- 907585f: Make `next` preservation composable, and loud when it is missing.
  
  Until now `?next=` only survived a sign-in redirect if a site adopted both
  `createAuthMiddleware` and `requireUser` verbatim: the middleware was the only
  thing that set the `x-nk-auth-path` header, the guard's sign-in URL builder was
  private, and a site that deviated from either lost `next` with no error. Every
  "sign in to see this page" landed on the default page instead.
  
  - `@ingram-tech/nk-auth/middleware` exports the two halves of the middleware on
    their own: `withAuthPathHeader(request, requestHeaders)` sets the header from
    a custom proxy in one line (the same `requestHeaders` shape as nk-i18n's
    `localeProxy`), and `clearStaleSession(request, config)` is the stale-cookie
    handshake. `createAuthMiddleware`'s middleware also accepts
    `{ requestHeaders }` so a site can forward its own headers through it.
  - `createAuthHelpers` exports `signInTarget()`, the sign-in URL with `next` and
    `stale` computed, so a site's own guard wrapper does
    `redirect(await signInTarget())` instead of re-deriving it.
  - Both accept `nextParam` (default `next`) and `isSafeNext` (default the
    internal-path validator), for a site with an existing param name or a
    trusted-origin allow-list.
  - Outside production, `signInTarget()` warns once when the header is absent,
    naming the two ways to wire it.

## 0.14.1

### Patch Changes

- 798b39d: Rewrite the READMEs for an outside reader. These packages are published under an
  open-source licence, but the prose addressed the reader as if they worked here:
  "the Ingram billing foundation", "every Ingram API looks the same", "the one
  shared email client for Ingram sites", "the fleet-uniform view". That framing is
  gone, along with the pose it came with — unsourceable claims ("the one SEO
  safeguard everyone forgets on Vercel"), negation-reframes, bold scattered on
  non-key phrases, and roughly forty mid-sentence em-dashes.
  
  Documented failure modes, gotchas and code examples are unchanged. No API,
  identifier, env var or technical claim was touched.
- Updated dependencies [798b39d]
  - @ingram-tech/nk-db@2.1.1

## 0.14.0

### Minor Changes

- 9314bf5: Session ids in public form. `createAuthHelpers(auth, { ids: { user, organization? } })`
  takes the site's registry helpers and presents `user.id`, `session.userId` and
  `session.activeOrganizationId` as public ids (`usr_…`, `org_…`) on every read
  through `getSession` / `getUser` / `requireSession` / `requireUser` — the same
  form nk-db 2's `idColumn` returns, so session ids compare with rows without a
  `publicId(...)` at each site. `encodeSessionIds` is exported for tests and
  custom readers. `backendJwtOptions({ audience, ids: { user } })` mints the
  backend JWT's `sub` and payload `id` the same way.
  
  Better Auth itself keeps working on raw uuids underneath, and values read
  straight from `auth.api.*` stay raw — the same rule as raw SQL vs `idColumn`.
  RLS needs no change: nk-db decodes a prefixed `sub` before it reaches
  `request.jwt.claims` (see its changeset).
  
  Without `ids`, nothing changes.

### Patch Changes

- Updated dependencies [9314bf5]
  - @ingram-tech/nk-db@2.1.0

## 0.13.6

### Patch Changes

- 9262afb: Publish `src/` alongside `dist/`, so the emitted `.js.map` and `.d.ts.map` files
  resolve. Bundlers no longer warn that "sourcemap points to missing source
  files", stack traces map back to real TypeScript, and go-to-definition lands on
  the annotated source instead of a generated `.d.ts`. Tests are excluded from the
  tarball.
- Updated dependencies [9278f83]
- Updated dependencies [9262afb]
  - @ingram-tech/nk-db@2.0.0

## 0.13.5

### Patch Changes

- e5a6f40: The id codec now lives in its own package, [`id758`](https://github.com/ingram-technologies/id758), which `@ingram-tech/nk-db` depends on. `@ingram-tech/nk-db/id` re-exports the whole `id758` surface, so existing imports keep working; `uuidGenerateId`, `toPrefixedId`, `fromPrefixedId` and `base58Id` are kept as deprecated aliases of `uuidv7`, `encodeId`, `decodeId` and `mintId`. One behaviour change inherited from `id758`: `fromPrefixedId` / `decodeId` now requires the full `prefix_<22 chars>` shape rather than decoding whatever follows the first underscore.
- Updated dependencies [e5a6f40]
  - @ingram-tech/nk-db@1.6.0

## 0.13.4

### Patch Changes

- ef86d0b: Tested against better-auth 1.7.0 (and `@better-auth/passkey` 1.7.0). nk-auth's
  own surface is unaffected — it uses core email/password and `signIn.social`,
  neither of which moved — so the peer range stays `^1.6.15` rather than rising
  to `^1.7.0`: sites can upgrade nk-auth without being forced onto 1.7.
  
  Sites that use the `genericOAuth` plugin do have a migration to do, and it is
  silent at build time:
  
  - `genericOAuth` no longer mounts its own endpoints. `auth.api.signInWithOAuth2({
    providerId })` is gone; the core `signInSocial({ provider })` replaces it.
  - The callback moved from `/api/auth/oauth2/callback/<provider>` to
    `/api/auth/callback/<provider>`, which means the redirect URI registered with
    the upstream provider has to be updated too.
  
  Note for `nk doctor`'s auth-shadow check: it derives plugin endpoints textually
  from better-auth's `dist/plugins`, and 1.7 still *contains* the old
  `createAuthEndpoint("/oauth2/callback/:providerId")` call even though the
  endpoint is no longer mounted. So a plugin-collision warning can now be stale
  for a second reason beyond "the plugin might not be enabled". These are
  warnings, never errors, so the check degrades gracefully — but do not read a
  plugin warning as proof the endpoint is live.
- 2b21f3a: Routine runtime dependency bumps: `jose` 6.2.9 (nk-auth), `stripe` 22.5.0
  (nk-billing), `intl-messageformat` 11.2.14 (nk-i18n), and `@wrksz/themes` 1.2.0
  (nk-themes). No API changes in any of them — the `@wrksz/themes` minor is
  purely additive (new `./client/use-hydrated` and `./script` subpath exports,
  neither re-exported by nk-themes today).
- f953443: `authBasePath` docs: note that a page matching a Better Auth endpoint shadows
  it (static segments beat the `[...all]` catch-all) and that `nk doctor` flags
  such collisions.
- Updated dependencies [3e6e51d]
  - @ingram-tech/nk-db@1.5.0

## 0.13.3

### Patch Changes

- 6cf2320: Raise runtime dependency floors to the current patch/minor releases.

  `nk-auth` moves to `jose` ^6.2.6, `nk-billing` to `stripe` ^22.4.0, `nk-i18n` to
  `intl-messageformat` ^11.2.13, and `nk-dev` to `oxlint` ^1.76.0, `knip` ^6.31.0
  and `@testing-library/jest-dom` ^6.10.0.

  No API changes. `nk-dev` ships the toolchain as real dependencies, so its bump
  is what moves a consuming site's linter and dead-code checker — the new `oxlint`
  reported no findings against this repo.

## 0.13.2

### Patch Changes

- bc027d5: Docs: auth links send from the default `notifications` local part, not
  `no-reply`. Auth mail is the first thing a user receives from a product and the
  mail they are most likely to answer ("I didn't request this", "this link is
  broken") — bouncing or silently dropping that reply is hostile at the worst
  possible moment. `fromAddress(displayName)` already defaults to `notifications`,
  so no code changes; the `no-reply` row is retired from the convention.

## 0.13.1

### Patch Changes

- 37e2aab: Export `AuthEmailKind`, `AuthEmailMessage` and `AuthEmailUser` from the package
  root. `makeEmailSenders` gained them in 0.13.0 but they were only reachable by
  deep-importing `./options.js`, so a site could not name the `kind` it switches on.

## 0.13.0

### Minor Changes

- 0aa46e5: `makeEmailSenders` now covers all three auth mails and hands your sender enough
  context to render a real, localized template.

  The message passed to `send` gains `kind` (`"verify-email" | "reset-password" |
"change-email"`), the full `user` (`id`, `email`, `name`), the raw `token`, the
  originating `request`, and `newEmail` on change-email. Existing senders that
  destructure `{ to, subject, url }` keep working unchanged.

  Adds **`sendChangeEmailConfirmation`**, so `user.changeEmail` no longer has to
  be hand-wired. That mattered more than it looks: `betterAuth()` receives its
  options through a generic, which switches **off** excess-property checking, so a
  callback under a wrong-but-plausible name — `sendChangeEmailVerification` is the
  one people reach for — compiles cleanly and never fires. Better Auth then falls
  through to sending the _verification_ mail to the **new** address, so the
  current address is never told the account is moving and the confirm-from-the-
  current-owner control silently does nothing. `options.ts` now pins all three
  callback names to the real Better Auth option types, so an upstream rename
  breaks nk-auth's build instead of quietly disabling a site's mail.

  Sites could previously only tell these mails apart by string-matching the
  English `subject`, and got no `user.id`, so auth mail could not be localized
  while every other message could. Switch on `kind` instead.

  The README's canonical example no longer shows `text: url, html: url` — a bare
  link reads as phishing on exactly the mails that need trust most. It now points
  at the registry's email components and the `no-reply` from-address convention.

### Patch Changes

- a98f265: Test files are now type-checked. Every package excluded `**/*.test.ts` from the
  one tsconfig it used for both building and type-checking, so `tsc` never looked
  at a single test — and vitest strips types without checking them, so nothing
  did. Type-level assertions in tests were silently dead.

  `tsconfig.json` now excludes only `node_modules` and `dist` (and is what
  `type-check` and your editor use); the new `tsconfig.build.json` adds the test
  globs back, so `dist` still ships no tests.

  Fixing the 49 errors this surfaced was mostly mechanical (missing `.js`
  extensions on relative imports, which the NodeNext base config has always
  required), but three were real:

  - **nk-auth** `migrations.test.ts` passed `migrationsTable`, which is not a
    `PgliteServerOptions` key and was silently ignored — the test applied its
    migration chain twice, once as a dependency chain and again as the default app
    chain. It now stubs the primary applier so it tests the shape it documents.
  - **nk-seo** `metadata.test.ts` read `.type` off the `OpenGraph` union, where it
    is only present on the variants.
  - **nk-i18n**'s missing-key tests pass keys an empty catalog types as `never`.
    They exercise the runtime missing-key policy, which exists for catalogs that
    drift at runtime, so they now carry an explicit `@ts-expect-error`.

- Updated dependencies [a98f265]
  - @ingram-tech/nk-db@1.4.2

## 0.12.3

### Patch Changes

- 74c0a40: Fix a false-positive startup error in `createAuthMiddleware`. The construction
  loop-safety check tested `signInPath.startsWith(protectedPath)`, a broader match
  than the per-request gate's segment-boundary check — so a safe config like
  `protectedPaths: ["/log"]` + `signInPath: "/login"` (or `protectedPaths: ["/"]`)
  threw even though `/login` is never actually gated. Both the guard and the
  request gate now share one segment-boundary `isProtected` predicate, so they
  can't drift. Genuine loops (`signInPath` equal to or nested under a protected
  path) still throw.

  Also documents that the legacy `bcryptPassword` preset silently truncates at
  bcrypt's 72-byte ceiling despite the 128-char policy — deliberately not
  length-guarded, since a guard would break verifying the legacy hashes it exists
  to support.

## 0.12.2

### Patch Changes

- b76d884: `createAuthHelpers`: memoize the validated session read per request with React `cache()`. A render fanning out many `getUser()` / `requireUser()` calls now validates the session against the database once per request instead of once per call (measured 9 → 1 validations on one consumer page render). Caveat: mutating the session mid-request and re-reading it through the helpers returns the pre-mutation snapshot; read `auth.api.getSession` directly in that case.
- Updated dependencies [af5209d]
  - @ingram-tech/nk-db@1.3.1

## 0.12.0

### Minor Changes

- 0aef304: Drop the `kysely@0.28.x` pin guidance. Better Auth's kysely adapter no longer imports `DEFAULT_MIGRATION_TABLE` from kysely's main entry (it mirrors the constant locally as of the v1.6.15 adapter, better-auth#9811), so kysely 0.29 no longer breaks the adapter or the Turbopack build. The `better-auth`/`@better-auth/passkey` peer floor is raised to `^1.6.15` to enforce that guarantee in the dependency range instead of in prose, and the README note is removed.
- c38b099: Add `authSecret()`, a standalone accessor for the session-signing secret that
  applies the same rule as `authEnv()` (strictly required in production, an
  insecure dev placeholder otherwise) without requiring `BETTER_AUTH_URL` or
  `DATABASE_URL`. Sites that derive their own `baseURL` and open their own
  database connection can now consume just the secret's prod/dev fallback instead
  of re-implementing that security-sensitive default in the app. `authEnv()` is
  unchanged and now composes the same underlying secret schema, so there is a
  single source of truth for the placeholder-vs-required behaviour.

## 0.11.1

### Patch Changes

- 1b1ca82: Security and correctness fixes across the gating slice:

  - `safeNext` / the middleware `next` param now reject backslashes and ASCII control characters. Browsers treat `\` as `/` in http(s) URLs and strip tab/newline while parsing, so values like `/\evil.com` or an encoded `/%09/evil.com` could previously be reflected into an off-origin redirect.
  - The stale-cookie self-heal now emits deletion cookies with the `Secure` attribute for `__Secure-`/`__Host-`-prefixed cookies. Browsers reject a non-Secure deletion of a prefixed cookie, so over HTTPS the dead session cookie was never actually cleared and the handshake re-ran on every visit.
  - `protectedPaths` match on segment boundaries: `"/app"` no longer gates `/application`.
  - `verifyBackendJwt` tolerates 5s of clock skew (jose defaults to 0, failing legitimate tokens at exp/nbf boundaries) and throttles the forced JWKS reload to once per 30s window, so requests with a made-up `kid` can no longer trigger unbounded refetches against the auth origin.
  - The packaged migration no longer creates the `pgcrypto` extension in a Supabase-specific `extensions` schema, which failed outright on plain Postgres/PGlite; `gen_random_uuid()` is core Postgres since v13, so the extension was unnecessary.
  - README: the route-handler example now uses `toNextJsHandler(auth)`; destructuring `auth.handler` (a plain function) yielded `GET = POST = undefined` and 405s on every auth endpoint.
  - `@ingram-tech/nk-db` is consumed via the `workspace:` protocol like every other internal dependency, and `build` cleans `dist/` first so removed modules can't ship in the tarball.

- Updated dependencies [c4eeaeb]
  - @ingram-tech/nk-db@1.2.0

## 0.11.0

### Minor Changes

- 3302e51: Fall back to an insecure `BETTER_AUTH_SECRET` placeholder outside production so
  local dev and tests run without hand-setting it.

  - When `NODE_ENV` is not `"production"`, a missing `BETTER_AUTH_SECRET` resolves
    to a well-known placeholder (`authEnv()` logs a one-time warning). This makes
    `nk dev` / plain `next dev` start with no auth setup, matching how `nk-db`
    supplies a local `DATABASE_URL`. The fallback lives in the owning package's env
    contract, not in the `nk` orchestrator.
  - In production the secret stays strictly required — a missing value still throws
    at startup, so a deploy can never sign sessions with a guessable secret.

## 0.10.0

### Minor Changes

- 1d9dcb9: Close the password reset/set loop so a site never touches Better Auth's
  `account` table or endpoint names directly.

  - `createAuthHelpers` gains `getLinkedProviders()` and `hasCredentialAccount()`
    (session-scoped, via Better Auth's `/list-accounts`). `hasCredentialAccount()`
    drives the "Change password" vs "Set password" decision on a security page: a
    social-only account has no email/password credential until it sets one.
  - New `useResetPassword(authClient, { token })` hook at
    `@ingram-tech/nk-auth/client` — the headless state machine for a token-consumer
    reset/set page (invalid-token, submitting, success, and length + match
    validation). The site brings its own shell; `error.code` is stable for i18n.
  - New pure `@ingram-tech/nk-auth/password` subpath (importable from both ends):
    `DEFAULT_MIN_PASSWORD_LENGTH` / `DEFAULT_MAX_PASSWORD_LENGTH`,
    `passwordSchema()`, `validateNewPassword()`, and `CREDENTIAL_PROVIDER_ID`, so
    the client form and the server validate against the same bounds.
  - `reset-password.test.ts` pins the Better Auth guarantee the set-password path
    relies on — `resetPassword` creates the `credential` account when the user has
    none — against a real instance, so an upstream upgrade can't silently break
    setting a password for a social-only account.
  - README §6 documents the whole flow, including the
    `.well-known/change-password` redirect convention for password managers.

## 0.9.1

### Patch Changes

- f14fdc4: Harden `verifyBackendJwt` against Better Auth signing-key rotation. jose's
  `createRemoteJWKSet` refuses to refetch the JWKS for its 30s cooldown after any
  fetch, so a token signed with a freshly rotated key (whose `kid` isn't yet in
  the cached set) failed for the whole cooldown window — surfacing as a ~30s burst
  of auth failures on every token-verifying request. On a `JWKSNoMatchingKey` miss
  we now force one `.reload()` (which bypasses the cooldown) and retry, so a
  rotation costs one extra fetch instead of a brief outage. Backward-compatible.
- Updated dependencies [f14fdc4]
  - @ingram-tech/nk-db@1.1.0

## 0.9.0

### Minor Changes

- 89268a8: Add `passkeyOptionsForBaseUrl(baseURL, rpName)`: derives the passkey plugin's
  `rpID` (the base URL's hostname — the WebAuthn effective domain, no scheme or
  port) and `origin` (the URL itself) from a single base URL, keeping them in
  lockstep. Covers the common single-origin site so consumers no longer hand-roll
  `new URL(baseURL).hostname`. Multi-origin / parent-registrable-domain sites
  still call `makePasskeyOptions` with explicit values.

### Patch Changes

- beb294e: Mark `bcryptPassword` as **legacy support only** (`@deprecated`): it exists
  solely so sites with pre-existing bcrypt hashes keep verifying. New sites should
  omit it and use Better Auth's default scrypt. The README's canonical `lib/auth.ts`
  no longer wires it, and a new "Migrating bcrypt passwords to scrypt" section
  documents the path (a dual-format verifier + lazy rehash-on-login or a reset
  campaign; Better Auth has the reset flow natively but no rehash-on-login and no
  "must reset" gate). `bcryptPassword` still works — no API change.

  Also drops the optional `@supabase/supabase-js` peer dependency (and the
  "Supabase RLS bridge" mention in the package description); the fleet is fully off
  Supabase, and RLS now lives in `@ingram-tech/nk-db` (`withRls` /
  `withRlsTransaction`).

- Updated dependencies [beb294e]
  - @ingram-tech/nk-db@1.0.0

## 0.8.0

### Minor Changes

- Drop Supabase support entirely — the fleet is fully on Better Auth.

  **Breaking.** Removed:

  - `createServerSupabase` / `ServerSupabaseConfig` (the RLS-aware supabase-js data
    client) and the `./supabase` source module.
  - `rlsJwtOptions` — the Supabase RLS bridge `jwt`-plugin preset
    (`role: "authenticated"` token for PostgREST `auth.uid()`).
  - The `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` env vars and
    the `supabaseUrl` / `supabaseAnonKey` fields on `AuthEnv` / `authEnv()`.
  - The `@supabase/supabase-js` (optional) peer dependency.

  **Migration:** access data over a direct `pg` connection and enforce per-request
  RLS with `withRls` / `withRlsTransaction` from
  [`@ingram-tech/nk-db`](https://github.com/ingram-technologies/nextkit/tree/main/packages/nk-db)
  — claims come from the Better Auth session, so `auth.uid()` policies fire
  unchanged with no JWT minting and no PostgREST. Drop the `jwt(rlsJwtOptions)`
  plugin and the `NEXT_PUBLIC_SUPABASE_*` env vars from your `betterAuth()` setup.
  The site's own backend-API token (`backendJwtOptions` / `verifyBackendJwt`) is
  unaffected.

## 0.7.6

### Patch Changes

- Updated dependencies
  - @ingram-tech/nk-db@0.9.0

## 0.7.5

### Patch Changes

- Updated dependencies
  - @ingram-tech/nk-db@0.8.0

## 0.7.3

### Patch Changes

- 95a6b49: Make the shared TypeScript base emit valid Node ESM and enforce it. The base
  preset (`@ingram-tech/nk-dev/tsconfig/base.json`) used `moduleResolution:
"bundler"`, which silently tolerates extensionless relative imports in
  `"type": "module"` packages and emits them verbatim — invalid under Node ESM /
  Turbopack, and a recurring source of `ERR_MODULE_NOT_FOUND` ("Cannot find
  module './x'"). Switched the base to `module`/`moduleResolution: "nodenext"`, so
  tsc now errors (TS2835) on any extensionless relative import.

  This surfaced the same latent defect in three packages, now fixed by adding
  explicit `.js` extensions to their relative imports: nk-i18n, newsletter, and
  nk-auth (their published `dist` previously shipped extensionless ESM).

  App consumers are unaffected: the Next.js preset (`nextjs.json`) overrides back
  to `moduleResolution: "bundler"`, so app source still needs no `.js` extensions.
  nk-auth also overrides to "bundler" because it imports `next/server` /
  `next/headers` / `next/navigation`, whose type exports don't resolve under
  NodeNext — its relative imports still carry `.js`, so its dist is valid ESM.

  - @ingram-tech/nk-db@0.6.0

## 0.7.2

### Patch Changes

- Move the id codec down to `@ingram-tech/nk-db/id`; `@ingram-tech/nk-auth/id`
  now re-exports it, so the public API is unchanged. The typed prefix registry
  `createIdRegistry()` is available from `@ingram-tech/nk-db/id`. Requires
  `@ingram-tech/nk-db@^0.5.0`.
- Updated dependencies
  - @ingram-tech/nk-db@0.5.0

## 0.7.1

### Patch Changes

- Updated dependencies [fdb7983]
  - @ingram-tech/nk-db@0.4.0

## 0.7.0

### Minor Changes

- d9f85fb: Stale sessions now self-heal, and sign-in returns the user to where they were
  headed.

  - `createAuthMiddleware` preserves the requested path as `?next=` when it
    redirects an unauthenticated user, injects an `x-nk-auth-path` header so server
    guards can do the same, and — on the `?stale=1` marker the guard adds for a
    present-but-invalid cookie — deletes the dead Better Auth cookies so a bad
    session is cleared instead of failing every request. New optional
    `sessionCookiePrefix` config (default `better-auth`).
  - `createAuthHelpers` gains an options arg (`signInPath`, `sessionCookiePrefix`).
    `requireUser` / `requireSession` now build the sign-in redirect automatically
    with `next` (from the header) and `stale=1` (when a session cookie is present
    but invalid) — so they **no longer take a `redirectTo` argument**. Also exports
    `safeNext` to validate a `?next=` param against open redirects.

  Breaking: `requireUser(redirectTo)` / `requireSession(redirectTo)` lost their
  parameter; set the destination via the `signInPath` option instead, and let
  `next` be derived automatically.

## 0.6.0

### Minor Changes

- `createAuthHelpers` now also returns `requireSession(redirectTo?)` — like
  `requireUser` but returns the full validated session, for callers that need the
  session id or active organization, not just the user.

## 0.5.0

### Minor Changes

- 882aa9e: Add App Router route-gating helpers that make the classic auth redirect loop
  structurally impossible.

  - `@ingram-tech/nk-auth/server` — `createAuthHelpers(auth)` returns validated,
    DB-backed `getSession` / `getUser` / `requireUser` / `redirectIfAuthenticated`,
    bound once to the site's Better Auth instance (generic over the site's session
    type, so the user shape stays fully inferred).
  - `@ingram-tech/nk-auth/middleware` — `createAuthMiddleware(config)` is a
    loop-safe edge middleware: it only redirects _cookie-less_ requests off
    `protectedPaths`, and optionally cookie-bearing requests off a front door. It
    refuses, at construction, to protect or front-door the sign-in path — the one
    optimistic redirect that lets a stale/revoked cookie ping-pong with the
    validated server guard forever.

  Adds `next` as an optional peer dependency (the new subpaths import it; the
  framework-agnostic core entry still does not).

## 0.4.1

### Patch Changes

- 5e1fab2: Bump the bundled `bcrypt` dependency from v5 to v6. Internal change only —
  the hash format is unchanged, so existing password hashes continue to verify.
- Updated dependencies [5e1fab2]
- Updated dependencies [5e2c767]
  - @ingram-tech/nk-db@0.3.0

## 0.4.0

### Minor Changes

- Add the base58 id codec on a new dependency-light `./id` subpath: `base58Id`,
  `toPrefixedId`, `fromPrefixedId` — a UUIDv7 rendered as a fixed-width 22-char
  Bitcoin-alphabet base58 body, matching the Ingram Cloud API's `agt_`/`smt_` ids
  (the same encoding of the same 16 bytes; cross-impl test vectors are shared).
  `uuidGenerateId` moves to `./id` too and is re-exported from the package root, so
  existing imports are unchanged. `./id` depends only on `node:crypto`, so a site
  can mint prefixed base58 ids without pulling bcrypt/passkey from `./options`.

### Patch Changes

- 258cd15: `createAuthPool` now delegates to `createPool` from the new `@ingram-tech/nk-db`
  dependency, so Better Auth and app queries share one pool implementation and TLS
  code path (the "one pool per process" rule). Its signature is unchanged. One
  behaviour change: connections to a local host (`127.0.0.1`/`localhost`) now cap
  at `max: 1` (required by the PGlite socket); non-local pools are unchanged.
- 0a8812a: Docs & comments: remove references to private product names (nextkit is open
  source — it describes the shared foundation generically, not the apps that
  consume it). No code or API changes.

## 0.3.0

### Minor Changes

- UUIDv7 ids + auth mounts at `/auth`, not `/api/auth`.

  - `uuidGenerateId` now mints **UUIDv7** (time-ordered, RFC 9562) instead of v4 —
    ids cluster by creation time for B-tree locality while staying UUID-shaped for
    Supabase `auth.uid()::uuid`. Affects only newly-minted ids; existing ids are
    unchanged.
  - New `authBasePath` export (`"/auth"`, also re-exported from `./paths` and
    `./client`). Better Auth should mount at `/auth` via `basePath: authBasePath`
    with the handler at `app/auth/[...all]/route.ts` — auth is a user-facing
    surface (sign-in, OAuth callbacks), not an internal `/api` machine endpoint.
    OAuth redirect URIs become `<site>/auth/callback/<provider>` and the JWKS
    `<site>/auth/jwks`; update provider consoles + the Supabase JWKS issuer when
    moving an existing site.

### Patch Changes

- 564413c: `createAuthPool` now connects to managed Postgres (e.g. Supabase) over TLS
  without chain verification when no `caCert` is given and the host is remote —
  Supabase's cert chain isn't in Node's trust store, so plain `pg` verification
  fails with "self-signed certificate in certificate chain" (this 500'd an app's
  login in production). Local connections stay non-TLS; `caCert` still does full
  verification. `sslmode` is stripped from the URL so `pg` honors the ssl object.
