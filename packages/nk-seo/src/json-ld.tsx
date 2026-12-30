/**
 * JSON.stringify hardened for inline `<script>` bodies. `<` is escaped so a
 * string value containing `</script>` (FAQ answers and article headlines often
 * come from a CMS) cannot terminate the tag and inject markup; U+2028/2029 are
 * escaped because they are valid JSON but not valid JS source.
 */
// U+2028/U+2029 via RegExp() so the source stays ASCII (a literal invisible
// character would be one editor "normalization" away from silently vanishing).
const LINE_SEPARATORS = new RegExp("[\\u2028\\u2029]", "g");

const SCHEMA_ORG = "https://schema.org";

/**
 * Several nodes as one JSON-LD document: a shared `@context` and the nodes under
 * `@graph`, the form JSON-LD defines for a set of nodes. A bare top-level array
 * is valid too, but readers that take the document's `@context` straight off the
 * parsed value find none on an array and fail. A node's own schema.org
 * `@context` moves up to the document; any other context stays on its node.
 */
const toDocument = (data: object | object[]): object => {
	if (!Array.isArray(data)) return data;
	const graph = data.map((node) => {
		if (!("@context" in node) || node["@context"] !== SCHEMA_ORG) return node;
		const { "@context": _context, ...rest } = node;
		return rest;
	});
	return { "@context": SCHEMA_ORG, "@graph": graph };
};

export const serializeJsonLd = (data: object | object[]): string =>
	JSON.stringify(toDocument(data))
		.replace(/</g, "\\u003c")
		.replace(LINE_SEPARATORS, (char) => {
			const hex = char.codePointAt(0)?.toString(16) ?? "";
			return "\\u" + hex;
		});

/**
 * Renders one or more schema.org JSON-LD nodes into a
 * `<script type="application/ld+json">`; several nodes become one `@graph`
 * document. Works in server and client components.
 *
 * @example
 * <JsonLd data={faqPage(items)} />
 * <JsonLd data={[organization(org), website(site)]} />
 */
export function JsonLd({ data }: { data: object | object[] }) {
	return (
		<script
			type="application/ld+json"
			// oxlint-disable-next-line no-danger -- serializeJsonLd escapes `<`, so content strings cannot break out of the script tag
			dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
		/>
	);
}
