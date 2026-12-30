# @ingram-tech/nk-seo

SEO primitives for Next.js:

1. **`<JsonLd>`** + **typed schema.org builders** — `faqPage`, `breadcrumbList`,
   `article`, `softwareApplication`, `organization`, `website`, `person`,
   `localBusiness`, `event`, `dataset`, `definedTerm`/`definedTermSet`, and a
   `createSeo` factory that resolves site-relative paths and injects your
   publisher.
2. **`createMetadata`** — a Next `Metadata` factory: canonical + OpenGraph +
   Twitter card from one title/description/path.
3. **`createSitemap` / `createRobots`** — `src/app/sitemap.ts` and `src/app/robots.ts`
   route helpers; `createRobots` blanket-disallows non-production hosts so
   Vercel preview / branch URLs never get indexed. **`createManifest`** does
   the same for `src/app/manifest.ts`; see [Site icons](#site-icons).
4. **`ogImageResponse`** (`@ingram-tech/nk-seo/og`) — a branded `next/og` share
   card that sidesteps the Satori multi-child pitfall.
5. **`<HreflangLinks>`** — self-referencing canonical plus per-locale `hreflang`
   alternates (query-param or path-prefix strategy).

The package root (`@ingram-tech/nk-seo`) is **pure** — builders and the metadata
factory, no React, so `sitemap.ts` and route handlers can import it freely. The
components live at `@ingram-tech/nk-seo/components`.

## Install

```bash
bun add @ingram-tech/nk-seo
```

`next` and `react` are optional peers. The package root is runtime-free of both;
the `/components` and `/og` entries need them (`/og` uses `next/og` and the
React JSX runtime).

## Structured data

```tsx
import { JsonLd } from "@ingram-tech/nk-seo/components";
import { createSeo } from "@ingram-tech/nk-seo";

const seo = createSeo({
	baseUrl: getServerUrl(),
	organization: {
		name: "Acme",
		url: "https://example.com",
		logo: "https://example.com/logo.png",
		sameAs: ["https://www.linkedin.com/company/acme"],
	},
});

// Homepage:
<JsonLd
	data={seo.softwareApplication({
		name: "Acme",
		applicationCategory: "BusinessApplication",
		operatingSystem: "Web",
		offers: { priceCurrency: "EUR", lowPrice: 59, highPrice: 299, offerCount: 2, url: "/pricing" },
	})}
/>
<JsonLd data={seo.faqPage(faqs)} />

// Blog post (path + image resolved, configured org used as publisher):
<JsonLd data={seo.article({ path: `/blog/${slug}`, headline, datePublished, authors: [{ name: author }] })} />
<JsonLd data={seo.breadcrumbs([{ name: "Home", path: "/" }, { name: "Blog", path: "/blog" }, { name: title, path: `/blog/${slug}` }])} />
```

`createSeo` resolves **nested** URL fields too: the organization's `url`/`logo`
and `offers.url` may be site-relative, as in the example above. The standalone
builders (`faqPage`, `article`, `breadcrumbList`, …) take absolute URLs directly
and resolve nothing.

Every builder returns a typed node (`FaqPageNode`, `ArticleNode`, …), so the
shape survives past the call site. `<JsonLd data={...} />` accepts a single node
or an array (e.g. `[organization(org), website(site)]` on the homepage), and
escapes `<` on serialization so CMS-sourced strings can't break out of the
`<script>` tag. An array is written as one document, `{ "@context":
"https://schema.org", "@graph": [...] }`, rather than a bare top-level array:
both are valid JSON-LD, but readers that take `@context` off the parsed document
fail on an array.

### Properties the builders don't cover

schema.org is much larger than any builder surface, so every builder takes an
`extra` object shallow-merged over the built payload (it wins on conflict).
Reach for it rather than dropping the whole node back to a literal:

```ts
website({
	name: "Acme",
	url: "https://example.com",
	extra: {
		alternateName: "ACME",
		inLanguage: ["en", "fr"],
		potentialAction: {
			"@type": "SearchAction",
			target: "https://example.com/search?q={search_term_string}",
			"query-input": "required name=search_term_string",
		},
	},
});
```

`extra` works on nested inputs too — `publisher: { name: "Acme", extra: {…} }`.
Values passed this way aren't reflected in the returned node type.

For a node type no builder covers, `<JsonLd data={…} />` takes **any** object or
array of objects. Hand-written nodes still get the `<` / U+2028 escaping, which
is worth preferring over `dangerouslySetInnerHTML` even with no builder
involved.

`article` covers `Article`, `BlogPosting`, `NewsArticle`, `ScholarlyArticle`,
`TechArticle` (the right type for API/developer docs) and `Report` via `type`.
`dataset` and `definedTerm`/`definedTermSet` mark up data and controlled
vocabularies:

```ts
<JsonLd
	data={seo.definedTerm({
		name: "Computer programming",
		termCode: "62.01",
		path: "/code/62.01",
		inDefinedTermSet: { name: "Acme classification", path: "/", version: "2025" },
		extra: { inLanguage: "en" },
	})}
/>
```

## Page metadata

```ts
// lib/metadata.ts
import { createMetadata } from "@ingram-tech/nk-seo";

export const pageMetadata = createMetadata({
	baseUrl: "https://example.com",
	siteName: "Acme",
	titleTemplate: "%s | Acme",
	defaultImage: "/images/og.png",
	locale: "en_US",
	twitterSite: "@acme",
});

// src/app/layout.tsx — metadataBase + default title (+ template when configured):
export const metadata = pageMetadata.root({ description: "The Acme platform." });

// src/app/services/page.tsx
export const metadata = pageMetadata({
	title: "Services",
	description: "AI deployment and custom agents.",
	path: "/services",
});
```

Produces `title`, `description`, a self-referencing `alternates.canonical`,
`openGraph`, and a `summary_large_image` Twitter card. Pass `noIndex`, `keywords`,
`type: "article"`, or per-page `alternates`/`openGraph`/`twitter` overrides as
needed — each is merged into the generated object and wins on conflict. With
`titleTemplate` set, `pageMetadata.root()` emits `title.template`, so plain page
titles render as "Services | Acme" without every page appending the suffix.

On a localized site give the factory the locale cluster once and every page
emits its `alternates.languages` (what Next renders as
`<link rel="alternate" hreflang>`, `x-default` included) and a canonical that
follows the address. `@ingram-tech/nk-i18n`'s routing object fits as-is:

```ts
export const pageMetadata = createMetadata({
	baseUrl: routing.baseUrl,
	siteName: "Acme",
	hreflang: routing, // or { locales, strategy, param, hrefLangTags }
});

// A dynamic page: the URL locale makes the canonical self-reference /fr/about.
return pageMetadata({
	title, description, path: "/about",
	urlLocale: await getUrlLocale(routing), // from "@ingram-tech/nk-i18n/next"
	locale: "fr_BE",                        // og:locale, overrides the site-wide one
});

// A static page (`force-static`): one document for every visitor, so no
// `urlLocale` — it canonicalizes to the bare, x-default address.
return pageMetadata({ title, description, path: `/posts/${slug}` });
```

This is the wiring to prefer over `<HreflangLinks>`: it needs no request
header, so it works on statically rendered routes, and there is nothing to
forget in middleware. Reach for the component, or the pure `hreflangAlternates`,
only on pages that don't go through `pageMetadata`.

## Sitemap & robots

```ts
// src/app/sitemap.ts
import { createSitemap } from "@ingram-tech/nk-seo";

export default () =>
	createSitemap({
		baseUrl: getServerUrl(), // your deployment's own origin
		routes: ["/", "/pricing", "/docs", "/faq", "/support"],
	});
```

`"/"` defaults to priority 1, every other route to 0.7; pass objects
(`{ path, lastModified, changeFrequency, priority, languages }`) to override, or
set `lastModified` / `defaultChangeFrequency` / `defaultPriority` site-wide.
Absolute URLs pass through untouched; a `priority` outside 0–1 throws (Google
would silently reject the whole entry). Localized routes can declare their
alternates — `languages: { en: "/about", fr: "/fr/about" }` — mirroring what
`<HreflangLinks>` emits on the page itself.

```ts
// src/app/robots.ts
import { createRobots } from "@ingram-tech/nk-seo";

export default () =>
	createRobots({
		baseUrl: getServerUrl(),
		isProduction: process.env.VERCEL_ENV === "production",
		disallow: ["/api/", "/internal/", "/login"],
	});
```

When `isProduction` is false the whole site is disallowed. Without it, Vercel
preview and branch deployments are crawlable and compete with the production
domain for the same content.

## Site icons

Next serves every icon from a file convention in `src/app`, so a site needs
files, not `metadata.icons`:

| File | Serves | For |
| --- | --- | --- |
| `src/app/icon.svg` | `/icon.svg` | modern browser tabs (the source for everything below) |
| `src/app/favicon.ico` | `/favicon.ico` | anything that asks for it by name: older browsers, crawlers, feed readers, bookmark sync |
| `src/app/apple-icon.png` | `/apple-icon.png` | iOS home screen and favourites, password-manager item icons |
| `public/icons/icon-{192,512}.png` | | Android and Chrome, via the manifest |
| `public/icons/icon-maskable-512.png` | | Android launchers, which crop it to their own shape |
| `src/app/manifest.ts` | `/manifest.webmanifest` | ties the PNGs to the site name and theme colour |

Next never generates `favicon.ico`; it serves the file you put there. Generate
the rasters once from `icon.svg` (`rsvg-convert` and ImageMagick):

```bash
svg=src/app/icon.svg; tmp=$(mktemp -d)
for s in 16 32 48 192 512; do rsvg-convert -w $s -h $s $svg -o $tmp/$s.png; done
magick $tmp/16.png $tmp/32.png $tmp/48.png src/app/favicon.ico
mkdir -p public/icons && cp $tmp/192.png public/icons/icon-192.png && cp $tmp/512.png public/icons/icon-512.png
# Opaque, padded variants: iOS renders transparency as black, and launchers crop
# a maskable icon to the central 80%.
pad() { rsvg-convert -w $2 -h $2 $svg -o $tmp/p.png
	magick -size $1x$1 xc:white $tmp/p.png -gravity center -composite -depth 8 $3; }
pad 180 144 src/app/apple-icon.png
pad 512 320 public/icons/icon-maskable-512.png
```

Swap `xc:white` for the brand background if the mark is light. Then:

```ts
// src/app/manifest.ts
import { createManifest } from "@ingram-tech/nk-seo";

export default () => createManifest({ name: "Acme", themeColor: "#0f172a" });
```

`createManifest` points at exactly the paths above (`SITE_ICONS`) and defaults
`display` to `"browser"`, since a website saved to a home screen should keep its
URL bar; pass `icons`, `display` or any other manifest member to override. Keep
`themeColor` equal to `viewport.themeColor`. `nk doctor` flags an empty or
non-ICO `favicon.ico`, a missing apple-icon or manifest, and a `metadata.icons`
block that duplicates the files.

## Open Graph image

`@ingram-tech/nk-seo/og` is a separate entry (it pulls in `next/og`), so the
package root and `/components` never carry the renderer.

```tsx
// src/app/opengraph-image.tsx  (and re-export from src/app/twitter-image.tsx)
import { ogImageResponse } from "@ingram-tech/nk-seo/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Acme — Ship faster";

export default () =>
	ogImageResponse({
		title: "Ship faster with Acme",
		subtitle: "The all-in-one platform for modern teams.",
		wordmark: "Acme",
		footer: "example.com",
		accent: "#565ac9",
	});
```

Pass `logo` (absolute URL or data URI) to replace the accent-square mark with
your logo, and `fonts` + `fontFamily` to render with your own typeface. `fonts`
is forwarded to `ImageResponse`, which takes raw TTF/OTF/WOFF data.

### Two ways the generated card silently doesn't reach your pages

Both fail with a green build and no warning; only fetching each page type shows
them.

**A page's own `openGraph` drops the inherited image.** Next attaches a
file-convention image to the segment that declares it, and sibling metadata
objects are *replaced*, not deep-merged — so any page whose `generateMetadata`
returns an `openGraph` object (i.e. any page setting `og:title`/`og:url`) emits
no `og:image` at all. The home page, sitting in the same segment as the image
file, looks perfectly correct throughout. Build the list once and spread it into
every page:

```ts
import { ogImageMetadata } from "@ingram-tech/nk-seo";

const images = ogImageMetadata({ baseUrl, path: "/opengraph-image", alt: "Acme" });
return { title, openGraph: { title, url, images } };
```

`createMetadata`'s `defaultImage` / per-page `image` already do this — point
either at the image route and every page it builds carries the card. The same
rule bites the root layout: an `openGraph` there with the image file under a
route group (the marketing tree) leaves the login page and every app route
with a card and no image. Keep the site image at the app root, where it also
serves at a stable `/opengraph-image` (under a group Next appends a hash to
the URL). `nk doctor` flags both shapes.

**Locale-negotiating middleware eats the image route.** A site that redirects
any path lacking a locale prefix also redirects `/opengraph-image`, so the card
URL never resolves. Put the file at `src/app/[locale]/opengraph-image.tsx` instead:
it dodges the redirect and gives per-locale cards from `params`.

The template follows the two Satori structural rules: every node with more than
one child sets `display: flex`, and text nodes are never mixed with sibling
elements. That is why the headline stays a plain string and the accent rides on
the mark rather than a coloured `<span>` inside the title.

Type-check won't help here: `ImageResponse` accepts all of
`React.CSSProperties` and Satori silently drops what it doesn't know. Two guards
cover that. `@ingram-tech/nk-dev`'s oxlint plugin ships `nextkit/satori-css`,
which flags unsupported style properties, `calc()`, and the two structural rules
in files that import `next/og` or are an `opengraph-image`/`twitter-image`
convention. And rendering remains the final validator: this package renders its
template through the real satori + resvg pipeline in its own tests, so a site
hand-rolling extra cards should add the same guard: a vitest file (node
environment) that renders each `opengraph-image.tsx` and asserts a valid PNG
comes out.

## Hreflang & canonical

Render in `<head>` from the root layout. By default it reads the `x-pathname`
request header — set it on the **forwarded request** in middleware (setting it
on the response does nothing: `headers()` in a server component reads incoming
request headers):

```ts
// middleware.ts
const requestHeaders = new Headers(req.headers);
requestHeaders.set("x-pathname", req.nextUrl.pathname);
return NextResponse.next({ request: { headers: requestHeaders } });
```

Copying `req.headers` first also overwrites any client-spoofed `x-pathname`.
Reading the header (`headers()`) opts the page into dynamic rendering, and on a
route that is already static (`force-static`, no request-time reads) the header
is simply empty — so a `<HreflangLinks>` in the root layout **throws under any
static page**. Sites with static routes should emit hreflang from metadata
instead (`createMetadata({ hreflang })`, above), which needs no header at all;
short of that, pass `pathname` explicitly from route params on the page itself
(React hoists `<link>` into `<head>` from anywhere in the tree) and keep the
header-reading instance out of layouts that static routes share.

```tsx
import { HreflangLinks } from "@ingram-tech/nk-seo/components";

// Query-param locales (?hl=fr):
<HreflangLinks baseUrl="https://example.com" locales={["en", "fr", "nl"]} />

// Path-prefix locales (/fr/about), default locale bare, regional hreflang tags:
<HreflangLinks
	baseUrl="https://example.com"
	locales={["en", "fr", "nl"]}
	strategy="prefix"
	defaultLocale="en"
	hrefLangTags={{ en: "en-BE", fr: "fr-BE", nl: "nl-BE" }}
	canonical={false}
/>
```

The cluster's **shape** is fixed and not configurable: every locale gets its own
address, the default included, and the bare path belongs to no locale — it is
the negotiating entry point that `x-default` names. `strategy` picks only the
encoding. `@ingram-tech/nk-i18n`'s `defineLocaleRouting` produces a valid config
for this, and `hreflangConfigFor(routing)` fills in `currentLocale` and the
pathname header correctly; prefer that over assembling a config by hand.

Pass `pathname` explicitly if you don't use the `x-pathname` header. When
neither is available the component **throws** instead of guessing — a silent
fallback would canonicalize every page to the homepage, the kind of site-wide
SEO bug nobody notices for months.

Two rules:

- **One canonical per page.** If your pages already set `alternates.canonical`
  (e.g. via `createMetadata`), render `<HreflangLinks canonical={false} />`.
- **The canonical must self-reference, and it follows the ADDRESS, not the
  rendered language.** A localized variant that canonicalizes to a different URL
  makes Google discard the whole hreflang cluster. Under `"query"` the bare path
  is the negotiating `x-default` and belongs to no locale, so `/pricing`
  canonicalizes to `/pricing` even while negotiation renders it in French — pass
  `currentLocale` only when the URL itself names a locale. The prefix strategy
  auto-detects it from the (possibly `/fr/…`-prefixed) pathname; the query
  strategy can't see the query string server-side, so
  [`hreflangConfigFor(routing)`](../nk-i18n/README.md) from
  `@ingram-tech/nk-i18n/next` is the wiring that gets this right for you.
- Building metadata instead of rendering links? `createMetadata({ hreflang })`
  does it on every page; the pure `hreflangAlternates` (package root) returns
  the same links for a hand-rolled `generateMetadata`:
  `{ canonical, links, languages }`, where `languages` is already keyed by
  hreflang for `Metadata.alternates.languages`.

## Verifying the cluster (`/verify`)

hreflang is a set of promises about **other** URLs, and nothing local can tell
you whether they hold. A site can emit a correct cluster while its middleware
redirects every URL in it away, or while each variant canonicalizes to the
default language. Both delete the non-default languages from search, neither
raises an error, and Search Console reports them as ordinary redirects and
duplicates months later. Fetch them:

```ts
import { assertHreflangCluster } from "@ingram-tech/nk-seo/verify";
import { routing } from "@/lib/i18n/routing";

await assertHreflangCluster(routing, ["/", "/pricing", "/docs/getting-started"]);
```

It fails on an advertised URL that redirects or isn't 200, a variant that
canonicalizes elsewhere, a missing or duplicated canonical, a non-reciprocal
cluster, and an `<html lang>` contradicting the `hreflang` it's advertised under.
`verifyHreflangCluster` returns the problems instead of throwing.

Run it against a real deployment: it is the only check here that sees what a
crawler sees. A `LocaleRouting` from `@ingram-tech/nk-i18n` is a valid config
for it.
