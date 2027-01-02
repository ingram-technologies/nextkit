# nextkit (for AI agents)

This is a **nextkit** site — Ingram Technologies' shared Next.js foundation.
Core idea: don't reinvent shared concerns — reach for the `@ingram-tech/*`
package. Stay a thin, standard Next.js app (bun · oxlint + oxfmt · strict TS).

## Hard rules

- **Public contact/signup forms MUST use `@ingram-tech/nk-forms`** — one
  `createFormsHandler` registry at `src/app/internal/forms/[form]/route.ts`
  (rate-limit → bot gate → validate → escaped-email deliver → uniform 200)
  and `useFormSubmit(formEndpoint(name))` + `HoneypotInput` client-side.
  Forms are plumbing, not API: never mount one under `/api/…` (see Route & URL
  conventions). For guarding a *non-form* endpoint (a checkout, an authed
  route), call nk-forms' `checkBot` / `verifyHuman` directly instead of the
  pipeline. Never ship a public form without the bot gate.
- **Routes live in `src/app/`, never a root `app/`.** Next prefers a root
  `app/` and silently ignores `src/app/` when both exist, and nk's checks and
  lint rules only look in `src/app/`. `nk doctor` rejects a root `app/`.
- **Send email only via `@ingram-tech/nk-email`** — never add another mail client.
- **Never trust an external request body's shape — validate it with Zod, never
  `as`-cast it.** Every `/api` route and webhook handler takes untrusted input;
  an `as` cast is a lie the type-checker can't catch at runtime.
  `nextkit/no-unvalidated-request-body` enforces this in `src/app/**/route.ts`:
  cast the parsed body to `unknown` on the way into a schema, never to a shape.
- Format/lint with **oxlint + oxfmt** via `nk` (`@ingram-tech/nk-dev`); don't
  reintroduce ESLint or Prettier (SQL isn't formatted — it's generated). nk-dev
  owns the toolchain: don't re-declare `oxfmt`/`oxlint` or the retired
  `@ingram-tech/{oxlint,typescript}-config` — `nk doctor` flags the drift.
  `typescript` is the one tool the site declares itself, at `^7` (the shared
  tsconfig sets `checkers`, which TS 6 rejects); `nk doctor` flags any other range.
  `nk` is optional convenience that only orchestrates the standard tools — the
  site must stay buildable with plain `next build` / `next dev`.
- **Type-check with `nk type-check`, not bare `tsc`.** A `tsc` error that
  points inside `.next/` (typically `.next/dev/types/validator.ts` after a
  route was deleted or `next dev` was killed mid-write) is stale generated
  output, not a source defect: `next typegen` does not rewrite the dev
  server's copy. `nk type-check` detects that case, removes the artifacts and
  retries; `nk clean` does the removal on its own. Don't hunt for the error in
  `src/`, and don't `rm -rf .next/types` by hand.

## Route & URL conventions

Keep the URL namespace honest about **who calls each route**:

- **`/auth/…` — sign-in, via `@ingram-tech/nk-auth`.** Better Auth mounts here
  through `basePath: authBasePath` (handler at `src/app/auth/[...all]/route.ts`,
  client `createAuthClient({ basePath: authBasePath })`) — **not** the framework
  default `/api/auth`. So **login / social OAuth callbacks are
  `<site>/auth/callback/<provider>`** (e.g. Google `…/auth/callback/google`) —
  that's the redirect URI you register with the IdP. Don't confuse it with
  *connector* OAuth (the app acting as a client to a provider), which lives at
  `/internal/connect/<provider>/callback` below.
- **`/api/…` — the app's public API contract, and nothing else.** Routes that
  are a *contract*: versioned, documented (OpenAPI via `nk-api`), something an
  external client or a typed frontend client could build on. The test is not
  "does the frontend fetch it" but "would we owe someone a deprecation if it
  changed". A form POST with one React consumer fails that test.
- **`/internal/…` — everything the app owns and nobody may build on.** Provider
  integrations, webhooks, workers, crons, and the site's own forms:
  - **`/internal/forms/<name>`** — public contact/signup forms, served by one
    `createFormsHandler` registry from `@ingram-tech/nk-forms`. GET mints the
    timing token, POST submits. This is the one anonymous, browser-called
    thing under `/internal`: it is gated by the bot layers and the site's rate
    limiter, **not** by the worker secret. Don't add one.
  - **`/internal/connect/<provider>/{start,callback}`** — the outbound OAuth /
    app-install handshake. `start` (session-gated) kicks off the redirect to the
    provider; **`callback` is the URL you register with the provider** — it
    finishes the exchange/records the install and redirects the user back into the
    app. e.g. `/internal/connect/slack/callback`, `/internal/connect/github/callback`.
    Both legs go through one `defineConnectFlow` from `@ingram-tech/nk-auth/connect`
    (signed state cookie, single use), never a hand-rolled state or a state that
    carries the org or user unsigned.
  - **`/internal/webhooks/<provider>`** — inbound provider webhooks (Slack,
    GitHub, Stripe, …). Authenticated by the provider's signature/secret, not a
    session. App-level (one URL per provider); route to the tenant from the
    payload (team id, installation id, …).
  - **`/internal/worker/<name>` · `/internal/cron/<name>`** — queue drains and
    scheduled jobs, gated by a shared worker secret (Vercel Cron / queue calls them)
    checked with `rejectUnlessBearerSecret` from `@ingram-tech/nk-api/bearer`, never a
    hand-rolled compare.

Rule of thumb: if a human navigates to it, it's a **page** (normal route tree);
if it's a contract someone else could build on, it's **`/api/…`**; if only this
app's own code, a provider, a cron, or a queue calls it, it's **`/internal/…`**.
Never put OAuth callbacks or webhooks in the UI/page tree, and never expose
internal plumbing — forms included — under `/api/`.

## Data & migrations

- **IDs are UUIDv7** — never UUIDv4 / `gen_random_uuid()` / `defaultRandom()` /
  nanoids. UUIDv7 is time-ordered, so it keeps index locality instead of
  fragmenting the B-tree on random inserts, and one uniform id format spans every
  table. On Postgres ≥18 the column default is native `uuidv7()`
  (`uuid("id").primaryKey().default(sql\`uuidv7()\`)`) and Better Auth gets
  `advanced.database.generateId: "uuid"`: on a Postgres adapter the DB mints
  its ordinary ids, and its deterministic single-use ids (the magic-link and
  email-OTP reservation, assertion `jti`s) come out uuid-shaped. Never `false`
  on uuid columns: those ids are then base64url and the insert fails, so the
  sign-in 500s. Only a site whose auth tables are still `text` passes
  `uuidGenerateId` (JS-minted UUIDv7 from `id758`). Never Better Auth's default
  JS nanoid. Ids that cross a **public contract** are skinned to `prefix_base58`
  via `id758` / `@ingram-tech/nk-db/id` (`createIdRegistry`) — never expose a raw UUID.
  External ids you don't mint (Stripe `cus_`, OAuth) stay `text`.
- **Application code only ever sees public ids** (`inv_…`); never convert by
  hand. Declare id columns with `idColumn(entity)` from
  `@ingram-tech/nk-db/id/drizzle`: a public id passed to a query is decoded at
  the column, and a row read back is already encoded (typed `Id<"invoice">`).
  In raw SQL and `psql`, the database converts: `where id = id758_decode($1)`,
  `select id758_encode('inv', id)` (functions from `@ingram-tech/nk-db/id/sql`,
  installed in PGlite automatically and in prod by one custom migration). So no
  `ids.x.decode(param)` before a query and no `ids.x.encode(row.id)` after one
  — `nextkit/no-id-codec-in-app-code` flags both; validate input with
  `ids.x.is(param)` instead. At the shell, `bunx id758 decode inv_…`.
- **Users and organizations are `usr_` / `org_` fleet-wide.** The prefixes are
  `SHARED_ID_PREFIXES` from `@ingram-tech/nk-db/id`, and `createIdRegistry`
  throws on any other prefix for `user` or `organization`, so a session or token
  means the same thing in every app. Opt in with `createAuthHelpers(auth, { ids
  })` (server reads), the `publicSessionIds({ ids })` Better Auth plugin (the
  browser's `useSession()`), and `backendJwtOptions({ ids })` (bearer `sub`).
  `withRls*` and `verifyBackendJwt` accept a raw-uuid or public `sub`, so tokens
  issued before the switch keep working. A raw-SQL-heavy app may keep raw uuids
  internally and skin only at its edges; the wire is the same.
- **Migrations don't auto-apply on deploy.** Code ships ahead of the prod schema
  unless someone runs the migration against the target DB — a page that reads a
  newly-added column 500s in prod until then. Apply migrations with
  `@ingram-tech/nk-db`'s drift-aware runner (`@ingram-tech/nk-db/migrate`), which
  surfaces the real Postgres error and pre-flights journal drift. Generate **and
  apply** in the same step; don't leave "run the migration" as a handoff.
- **A migration that moves data asserts how much it moved.** Any backfill /
  seed / copy counts the rows it expects, compares that to the `row_count` it
  got (`get diagnostics`), and `raise exception`s on a mismatch — inside the
  transaction, before commit. A blind move that touches nothing (an RLS mask, a
  wrong `where`) otherwise reports success, and the drop of the source columns
  in the same migration makes it unrecoverable.
- **Never edit a migration that has been applied.** The runner records
  `sha256(file)`, so the bytes are history: editing one drifts every database
  that already ran it, and drizzle never looks at the file again to notice.
  Express the change as a **new** migration. `drizzle/_seal.json` pins the
  hashes and `nk check` fails on a mismatch — if it does, `git checkout` the
  file rather than resealing. After generating a migration, run **`nk
  migrations`** and commit `_seal.json` in the same commit as the `.sql`.
  `nk migrations --reseal` exists only for a deliberate squash, which also
  requires reconciling every database with `nk-pg-migrate --baseline`.
- **A clean `db:generate` does not mean the chain matches the database.**
  drizzle diffs `schema.ts` against `meta/*_snapshot.json`, never against the
  `.sql` files, and the snapshot can't model functions, triggers, `DEFERRABLE`
  constraints, grants or roles. Anything regenerated from `schema.ts` drops
  those clauses silently. `nk migrations --ddl` lists which migrations carry
  them; verify against a real database before trusting a regenerated chain.
- **Never hand-append unmodelled DDL to a generated migration.** A generated
  file must stay exactly what `drizzle-kit generate` produced, or the snapshot
  becomes an active lie about a file drizzle believes it owns — and the next
  regenerate re-emits those objects without your clauses. Put functions,
  triggers, `DEFERRABLE`, grants and roles in `drizzle-kit generate --custom`
  migrations instead.
- **Merging two branches that both added migrations? Check the journal.**
  drizzle applies files by `when > max(created_at)`, so a migration whose `when`
  lands below one already applied is skipped silently and forever.
  `nk-pg-migrate` refuses to run in that state (`MigrationOrderError`); fix it
  by raising the stranded entry's `when` in `meta/_journal.json` — never by
  editing the `.sql`, which would break the hash every database recorded.
- **`drizzle-kit` is GENERATE-ONLY — it must never apply schema.** Use it for
  `drizzle-kit generate` (and `generate --custom` for a package-owned/raw SQL
  migration). Applying is always **`nk-pg-migrate`** (the bin from
  `@ingram-tech/nk-db`): `bun run db:migrate`, and check first with
  `db:migrate:status`. Two commands are banned, and `nk doctor` fails on either:
  - **`drizzle-kit push`** applies a diff straight to the live DB with no
    migration file and no journal entry. It is the schema-drift source — it has
    already drifted a production database in this fleet, and where the dev DB is
    shared it rewrites everyone's. To iterate locally, rebuild from migrations
    (the PGlite harness / your `dev:*fresh` script), don't push.
  - **`drizzle-kit migrate`** is opaque: it exits non-zero with no message (even
    on a clean no-op) and hides journal drift.

## Shared engineering conventions

- **Next.js 16:** version 16 has breaking changes vs older training data. Check
  `node_modules/next/dist/docs/` before writing framework code, and heed
  deprecation notices.
- **TypeScript and React:** strict TypeScript, tabs for indentation, server
  components by default (`"use client"` only when needed). Tailwind v4 +
  shadcn/ui on Base UI; `lucide-react` icons with `*Icon` suffix (`CheckIcon`).
  Keep `knip` green. No `oxlint-disable` without `-- <reason>`, no
  `as unknown as T`, no non-null assertions (`!`).
- **Database and SQL safety:** never fire-and-forget DB mutations (check every
  insert/update/delete result). Always alias tables and qualify column names in
  raw SQL (migrations, RPCs, queries) so correlated subqueries cannot silently
  resolve against the wrong table. That includes a Drizzle `sql` subquery in a
  single-table `.select({...})` or `.returning({...})`: Drizzle renders its
  interpolated columns without their table, so write the outer column
  qualified in the SQL text (`nextkit/no-unqualified-column-in-select-subquery`
  flags it).
- **Clean switches:** delete replaced paths in the same change. Avoid
  compat/transition windows or dual-form wire acceptance unless requested.
  After mechanical codemods, verify declarations structurally against the
  original; `type-check` alone does not prove faithfulness.
- **Testing and verification:** test DB code against PGlite rather than
  hand-rolling DB mocks; never pin English prose in tests; pass
  `--maxWorkers=2` when running Vitest and cap concurrent subagents running
  CI/tests/builds at 4. For UI changes, verify with a connected browser or
  report the UI as visually unverified (never fake-seed or curl-scrape as a
  proxy).
- **Deploys and infrastructure:** never add Vercel env vars with `--sensitive`
  (use regular/Encrypted so they stay readable). When a site pins Bun in
  `vercel.json` (`npx --yes bun@<version>`), bump it when local Bun moves.
  Keep every Pulumi workspace on TypeScript 5 and verify with `pulumi preview`,
  not `tsc`.
- **Prose and commits:** no em dashes in any prose, copy, docs, comments, or
  commit messages. Wrap commit message body lines at 72 characters.

## Large-scale / structural edits

For a **mechanical change repeated across many files** — rewrite an import,
rename an API, add a prop, reshape a call — don't hand-edit file by file or reach
for `sed`. Use **`nk ast-grep`** (`@ingram-tech/nk-dev`): AST-aware structural
search & rewrite of TS/TSX via the vendored ast-grep. **Before starting such a
refactor, read the skill at
`node_modules/@ingram-tech/nk-dev/skills/ts-codemod.md`** — it covers the
search → preview → apply → `nk format` + `nk type-check` workflow, pattern
syntax, and the syntactic-not-semantic limits (when to step up to a type-aware
tool instead). One-off single-file edits: just edit the file.

## What nextkit provides (reach for these)

- `@ingram-tech/nk-email` — Cloudflare email: `sendEmail`, `fromAddress`
- `@ingram-tech/nk-log` — namespaced structured logger: `createLogger(namespace, { minLevel?, formatError? })` with level filtering (`LOG_LEVEL`) and `context.error` normalization
- `@ingram-tech/nk-auth` — Better Auth foundation.
  **`better-auth` and `@better-auth/*` move only with nk-auth**, pinned to the
  exact version its `peerDependencies` names (never a range; `nk doctor` fails
  either): a Better Auth version that changes a table ships as a delta in
  nk-auth's migration chain, and the order on every site is bump, `db:migrate`
  against the target database, then deploy. `createAuthHelpers` refuses to
  serve a session while the recorded chain lags the installed package.
  Presets you spread into your own `betterAuth()` (mounts at `/auth` via `authBasePath`; org / JWT / passkey / pool / client helpers). Don't hand-roll session reads or auth middleware — bind `createAuthHelpers` (`getUser` / `requireUser` / `redirectIfAuthenticated`, from `@ingram-tech/nk-auth/server`) and gate routes with the loop-safe `createAuthMiddleware`. A site with its own proxy sets the `next`-preserving header with `withAuthPathHeader(request, requestHeaders)` instead (and `clearStaleSession` for the stale-cookie handshake); a site wrapping the guards redirects to `await signInTarget()` rather than the bare sign-in path. A redirect target read from a request (`?next=`, `?redirectTo=`) goes through `safeNext(value, { exclude })` from `@ingram-tech/nk-auth/redirect`, never a hand-written `startsWith("/") && !startsWith("//")`, which `/\evil.com` walks through (`nextkit/no-hand-rolled-redirect-check` flags it). A password reset must end delegated access: `revokeOnPasswordReset()` in `plugins` (already inside `mcpAuthServer`) ends the user's sessions and OAuth grants; site-specific revocations go in `emailAndPassword.onPasswordReset`, which nk-auth never sets. Sign-in and security pages follow its "Password managers, passkeys and 2FA" section: `usePasskeyAutofill` + `PASSKEY_AUTOFILL_EMAIL`, `totpEnrollment` for 2FA setup, and the `/.well-known` handlers. An external system (an integrator's server, a script) gets an API key, never a session: `apiKeys({ prefix })` from `@ingram-tech/nk-auth/api-keys` in `plugins`, and `readApiKey(auth, headers, { prefix })` in the site's API layer before the session (`invalid` is a 401, not a fall-through), scoping by the key's `metadata` / `permissions`, which only narrow
- `@ingram-tech/nk-db` — Postgres data layer: `createPool` (one TLS-aware pool) + `createQueries` (raw SQL) + `createDb` (Drizzle), the PGlite dev/test harness at `@ingram-tech/nk-db/pglite`, the prefixed-id codec (the standalone `id758` package) at `@ingram-tech/nk-db/id`, and the drift-aware migration runner at `@ingram-tech/nk-db/migrate`
- `@ingram-tech/nk-api` — the standard HTTP API seam (Hono + `@hono/zod-openapi`): one `{ error, details? }` envelope, `createApiApp` / `createRouter`, auth + multi-tenant resource-scope middleware, pagination helpers, and an emitted OpenAPI/Swagger doc. Reach for it instead of hand-rolling route handlers
- `@ingram-tech/nk-billing` — Stripe primitives: subscriptions, a Stripe-side wallet, and an optional Postgres credit ledger behind the `/credits` subpath. Prices resolve at runtime by Stripe `lookup_key` — **never hardcode a price id**, so test and live share one code path
- `@ingram-tech/nk-forms` — the public contact/signup submission pipeline: `createFormsHandler` + `defineForm` (one registry at `/internal/forms/[form]`; each entry runs rate-limit → bot gate → validate → escaped-email deliver → uniform 200), `renderNotificationEmail`, and `useFormSubmit(formEndpoint(name))` / `HoneypotInput` (`/react`); `handleFormSubmission` / `mintFormToken` for a standalone route. It owns the invisible bot-protection layers too (honeypot + signed timing token + Vercel BotID); `verifyHuman` / `checkBot` are exported from the root for non-form endpoints
- `@ingram-tech/nk-i18n` — type-safe, English-as-key i18n: the English source text *is* the key (no `en.json`), ICU MessageFormat, colocated JSON catalogs, plus **locale URL routing** (`defineLocaleRouting` + a fixed URL→account→cookie→`Accept-Language`→country precedence, wired to Next at `/next`). A URL that names a locale must serve it with a 200 — never redirect `?hl=fr` away, or every hreflang annotation on the site points at a URL that doesn't serve the language it claims. See `docs/i18n-routing.md`
- `@ingram-tech/nk-marketing` — Postgres-backed marketing & lifecycle email: contacts + consent, newsletter broadcast audiences, and idempotent triggered campaigns, with RFC 8058 one-click unsubscribe
- `@ingram-tech/nk-seo` — SEO toolkit: metadata factory, JSON-LD builders, sitemap/robots/manifest routes, hreflang + canonical links, and an OG image template. Icons are files in `src/app` (`icon.svg`, a real `favicon.ico`, `apple-icon.png`) plus `createManifest`, never a `metadata.icons` block; `nk doctor` checks the set
- `@ingram-tech/nk-blog` — file-indexed blog engine: frontmatter contract, limited-MDX rendering with a component vocabulary, RSS, blog SEO, GitHub publishing
- `@ingram-tech/nk-dev` — the whole dev toolchain in one devDependency: the `nk` command (`nk dev` boots local PGlite via `@ingram-tech/nk-db` if installed, then Next; plus `nk format` / `lint` / `knip` / `check` / `type-check` / `test` / `build`), the shared oxlint + oxfmt / TypeScript / Vitest config, knip, the oxfmt format-on-commit hook, and this guide. `nk check` runs every fast checker (oxlint, oxfmt, knip) in one gate; `nk doctor --fix` reconciles a site back to the canonical toolchain. `nk init` scaffolds a site to use it all.

For detail on any package, read its README in `node_modules/@ingram-tech/<pkg>/`.
