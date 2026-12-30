---
"@ingram-tech/nk-seo": minor
---

`<JsonLd>` and `serializeJsonLd` write several nodes as one JSON-LD document, `{ "@context": "https://schema.org", "@graph": [...] }`, instead of a bare top-level array. Both forms are valid and mean the same thing to search engines, but readers that take `@context` off the parsed document fail on an array. Each node's schema.org `@context` moves up to the document; a node with any other context keeps it. A single node is written as before.
