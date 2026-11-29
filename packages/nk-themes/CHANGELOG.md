# @ingram-tech/nk-themes

## 0.3.1

### Patch Changes

- 2ce38e9: Dependency floors raised to current patch and minor releases.

## 0.3.0

### Minor Changes

- 9e22445: @wrksz/themes 2. `ThemeProvider` is now synchronous and no longer reads the
  theme cookie on the server, so the root layout stops forcing request-time
  rendering on every page. There is still zero flash: the pre-paint script reads
  the cookie. `useTheme` returns `undefined` until hydration. A site whose
  server-rendered markup must know the mode now calls `getTheme()` and passes
  `<ThemeProvider initialTheme={mode}>`. `forcedTheme` no longer persists to the
  cookie, and changing `initialTheme`/`storageKey` after mount no longer
  re-initializes. Requires TypeScript 5.9+.

## 0.2.4

### Patch Changes

- c3554e1: Raise the `react` / `react-dom` peer floors to ^19.3.0 (additive release: ViewTransition, fragment refs, independent transitions). No API change.

## 0.2.3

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

## 0.2.2

### Patch Changes

- 9262afb: Publish `src/` alongside `dist/`, so the emitted `.js.map` and `.d.ts.map` files
  resolve. Bundlers no longer warn that "sourcemap points to missing source
  files", stack traces map back to real TypeScript, and go-to-definition lands on
  the annotated source instead of a generated `.d.ts`. Tests are excluded from the
  tarball.

## 0.2.1

### Patch Changes

- 2b21f3a: Routine runtime dependency bumps: `jose` 6.2.9 (nk-auth), `stripe` 22.5.0
  (nk-billing), `intl-messageformat` 11.2.14 (nk-i18n), and `@wrksz/themes` 1.2.0
  (nk-themes). No API changes in any of them — the `@wrksz/themes` minor is
  purely additive (new `./client/use-hydrated` and `./script` subpath exports,
  neither re-exported by nk-themes today).

## 0.2.0

### Minor Changes

- 53e92af: New package: color-mode theming (light / dark / system) for nextkit sites, a thin
  wrapper over `@wrksz/themes` that pins the dependency once and ships the house
  defaults so sites never wire theming — or patch the vendor — themselves.

  - `@ingram-tech/nk-themes/next` — a `<ThemeProvider>` with cookie storage
    (zero-flash SSR, no injected inline script), `.dark`-class attribute for
    Tailwind, system-following, and no transition flash; every default overridable.
    Plus `getTheme` for server/middleware reads.
  - `@ingram-tech/nk-themes/client` — `useTheme` (same shape as `next-themes`)
    re-exported, and a headless, icon-dependency-free `<ThemeToggle>`.
  - `@ingram-tech/nk-themes` — server-safe `THEME_MODES` / `ThemeMode` /
    `isThemeMode` and shared types, for building a light/dark/system control.

  Owning the vendor here means one version pin and a single place to override,
  patch, or replace it — sites depend on `@ingram-tech/nk-themes`, never on
  `@wrksz/themes` directly.
