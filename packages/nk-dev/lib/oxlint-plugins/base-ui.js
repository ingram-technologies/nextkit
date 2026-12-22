// nextkit oxlint JS plugin: catch Radix-era props left on Base UI
// (@base-ui/react) shadcn wrappers that silently do nothing post-migration.
//
// The trap: a Radix prop whose name is also a valid native DOM attribute is
// accepted by Base UI's wrapper prop types (they extend the rendered element's
// DOM props) and then dropped at runtime. `onSelect` on a menu item is the
// canonical case: it type-checks as the DOM text-selection handler on the
// rendered <div>, so tsc stays silent, and it never fires on click. The menu
// action just does nothing. Base UI's Menu.Item activates via `onClick`.
//
// tsc CANNOT catch this class (the prop is a legitimate DOM attribute), which
// is exactly why it needs a lint rule. Note the mirror image: non-DOM Radix
// renames (asChild -> render, forceMount -> keepMounted, onValueCommit ->
// onValueCommitted, delayDuration -> delay, Accordion type -> openMultiple) are
// NOT listed here because they are not valid DOM attributes, so tsc already
// errors on them. Only add an entry when the old prop is a valid DOM attribute
// on the element the wrapper renders (i.e. genuinely silent). Otherwise you add
// noise that duplicates the type-checker.
//
// Matching is by the shadcn wrapper's JSX element name, which is stable across
// nextkit sites. Aliased imports (rare) are not matched; that is an accepted
// limitation, not a correctness hole (the type-checker still guards renames).
//
// The same component names exist in Radix-based shadcn, where `onSelect` is the
// CORRECT API. So the rule only activates for projects that actually depend on
// @base-ui/react; on Radix (or UI-less) sites it is inert. This lets the shared
// nextkit ruleset enable it as an error fleet-wide without false positives.

import { fileUsesBaseUi } from "./base-ui-project.js";

// component name -> { bannedProp: replacementProp }
const BANNED = {
	// Base UI Menu.Item (and its checkbox/radio variants) activate via onClick.
	DropdownMenuItem: { onSelect: "onClick" },
	DropdownMenuCheckboxItem: { onSelect: "onClick" },
	DropdownMenuRadioItem: { onSelect: "onClick" },
	ContextMenuItem: { onSelect: "onClick" },
	ContextMenuCheckboxItem: { onSelect: "onClick" },
	ContextMenuRadioItem: { onSelect: "onClick" },
	MenubarItem: { onSelect: "onClick" },
	MenubarCheckboxItem: { onSelect: "onClick" },
	MenubarRadioItem: { onSelect: "onClick" },
};

const elementNameOf = (attributeNode) => {
	const opening = attributeNode.parent;
	if (!opening || opening.type !== "JSXOpeningElement") return null;
	const name = opening.name;
	return name && name.type === "JSXIdentifier" ? name.name : null;
};

const RADIX_DOM_ATTR_RE = /\bdata-radix-[a-z0-9-]+/i;

const noRadixPropsOnBaseUi = {
	meta: {
		type: "problem",
		docs: {
			description:
				"Disallow Radix-era props and DOM selectors that Base UI wrappers silently ignore",
		},
	},
	create(context) {
		if (!fileUsesBaseUi(context)) return {};
		const reportRadixSelector = (node, value) => {
			const match = RADIX_DOM_ATTR_RE.exec(value);
			if (!match) return;
			context.report({
				node,
				message: `\`${match[0]}\` is a Radix DOM attribute and never matches on a Base UI site. Query a Base UI/shadcn attribute (e.g. \`[data-slot=...]\` or \`[data-open]\`) instead.`,
			});
		};
		return {
			JSXAttribute(node) {
				if (!node.name || node.name.type !== "JSXIdentifier") return;
				const banned = BANNED[elementNameOf(node)];
				if (!banned) return;
				const replacement = banned[node.name.name];
				if (!replacement) return;
				context.report({
					node: node.name,
					message: `\`${node.name.name}\` does nothing on this Base UI component and is silently dropped at runtime. Use \`${replacement}\` instead (a Radix -> Base UI leftover the type-checker cannot catch).`,
				});
			},
			Literal(node) {
				if (typeof node.value === "string") {
					reportRadixSelector(node, node.value);
				}
			},
			TemplateElement(node) {
				const raw = node.value?.cooked ?? node.value?.raw ?? "";
				if (raw) reportRadixSelector(node, raw);
			},
		};
	},
};

export default {
	meta: { name: "nextkit" },
	rules: { "no-radix-props-on-base-ui": noRadixPropsOnBaseUi },
};
