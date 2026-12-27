import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";

/** The line that imports the shared guide into an AGENTS.md (or CLAUDE.md). */
export const GUIDE_IMPORT = "@./node_modules/@ingram-tech/nk-dev/guide.md";

const GUIDE_FILES = ["AGENTS.md", "CLAUDE.md"];

// Matches either an `@import` line (`@./node_modules/@ingram-tech/nk-dev/guide.md`,
// `@./web/node_modules/@ingram-tech/nk-dev/guide.md`) or a plain path reference
// (`node_modules/@ingram-tech/nk-dev/guide.md`) inside an AGENTS.md.
const IMPORT_RE = /(?:@\S*|\bnode_modules\/@ingram-tech\/)nk-dev\/guide\.md/;

function readDeps(cwd) {
	try {
		const pkg = JSON.parse(readFileSync(resolve(cwd, "package.json"), "utf8"));
		return { ...pkg.dependencies, ...pkg.devDependencies };
	} catch {
		return null; // no/unreadable package.json — nothing to enforce
	}
}

/**
 * Every AGENTS.md and CLAUDE.md from `cwd` up to the repository root, nearest
 * first (AGENTS.md before CLAUDE.md at each level). Stops at the directory
 * holding `.git`: a guide file above the repository is absent in CI, and must
 * not pass the gate on one machine only.
 */
function agentGuideFiles(cwd) {
	const files = [];
	let dir = resolve(cwd);
	for (;;) {
		for (const name of GUIDE_FILES) {
			const file = resolve(dir, name);
			if (existsSync(file)) files.push(file);
		}
		const parent = dirname(dir);
		if (existsSync(resolve(dir, ".git")) || parent === dir) return files;
		dir = parent;
	}
}

/** The AGENTS.md or CLAUDE.md that references the guide, from `cwd` up to repo root. */
function findGuideImport(cwd) {
	const files = agentGuideFiles(cwd);
	return {
		files,
		importer: files.find((file) => IMPORT_RE.test(readFileSync(file, "utf8"))),
	};
}

/**
 * nextkit's shared agent guidance (`@ingram-tech/nk-dev/guide.md`) only reaches
 * an AI agent if an AGENTS.md (or legacy CLAUDE.md) it loads imports or points
 * to it. When `@ingram-tech/nk-dev` is a dependency, assert that an AGENTS.md
 * or CLAUDE.md from here to the repository root references the guide.
 *
 * Returns `{ ok, reason }`. `ok` is true when there's nothing to enforce (the
 * package isn't a dependency) or the reference is present; `reason` explains a
 * miss.
 */
export function checkAgentGuideImport(cwd = process.cwd()) {
	const deps = readDeps(cwd);
	if (!deps || !deps["@ingram-tech/nk-dev"]) return { ok: true };

	const { files, importer } = findGuideImport(cwd);
	if (importer) return { ok: true };
	if (files.length === 0) {
		return {
			ok: false,
			reason: "depends on @ingram-tech/nk-dev but has no AGENTS.md (or CLAUDE.md) referencing its guide",
		};
	}
	return {
		ok: false,
		reason: "AGENTS.md/CLAUDE.md does not reference @ingram-tech/nk-dev/guide.md, and none above it up to the repository root does (shared agent guidance won't load)",
	};
}

/**
 * Make the guide reach the agent working in `dir`: when no AGENTS.md or
 * CLAUDE.md from `dir` to the repository root references it, add the import to
 * `dir/AGENTS.md` (or an existing `dir/CLAUDE.md` if no `AGENTS.md` exists),
 * creating `AGENTS.md` if needed. Idempotent. Returns a short past-tense note.
 */
export function ensureGuideImport(dir) {
	const { importer } = findGuideImport(dir);
	if (importer) {
		return `${relative(dir, importer) || basename(importer)} already references the agent guide`;
	}
	const agentsFile = resolve(dir, "AGENTS.md");
	const claudeFile = resolve(dir, "CLAUDE.md");
	const file = existsSync(agentsFile)
		? agentsFile
		: existsSync(claudeFile)
			? claudeFile
			: agentsFile;
	const name = basename(file);
	if (!existsSync(file)) {
		writeFileSync(file, `# Project\n\n${GUIDE_IMPORT}\n`);
		return `wrote ${name} with the agent-guide import`;
	}
	const body = readFileSync(file, "utf8");
	writeFileSync(file, `${body.replace(/\n*$/, "")}\n\n${GUIDE_IMPORT}\n`);
	return `added the agent-guide import to ${name}`;
}
