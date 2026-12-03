/**
 * Help text for `nk` and each of its commands.
 *
 * `nk <command> --help` (or `-h`, or `nk help <command>`) must never run the
 * command: `init` writes files and `doctor --fix` edits package.json, so a
 * help flag that fell through would be destructive. Commands that wrap one
 * underlying tool (`passthrough`) print their own help, then hand the args,
 * `--help` included, to that tool so its flags are listed too.
 */

/**
 * @typedef {object} CommandHelp
 * @property {string} usage    The synopsis after `nk `.
 * @property {string} summary  One line for the command list in `nk --help`.
 * @property {string} details  What the command does, and its flags.
 * @property {string} [passthrough] The tool whose own `--help` follows.
 */

/** @type {Record<string, CommandHelp>} */
export const COMMANDS = {
	init: {
		usage: "init",
		summary: "Scaffold this project to use nextkit.",
		details: `Writes the oxlint / oxfmt / TypeScript / Vitest config, the
format-on-commit hook, and the agent-guide import. Files that
already exist are skipped, never overwritten.`,
	},
	doctor: {
		usage: "doctor [--fix]",
		summary: "Report drift from the canonical nk-dev toolchain.",
		details: `Checks scripts, superseded deps, config extends, the guide import,
the migration chain, auth pages shadowing Better Auth endpoints,
and the pinned better-auth version. Exits non-zero on errors.

Options:
  --fix   Apply every auto-fixable finding.`,
	},
	dev: {
		usage: "dev [...]",
		summary: "Start the Next dev server (Turbopack).",
		details: `Boots local PGlite first when @ingram-tech/nk-db is installed (no
Docker), applying the drizzle/ migrations and nk-auth's chain.
Otherwise runs \`next dev --turbopack\`. Extra args go to the dev
server.`,
	},
	format: {
		usage: "format [--check]",
		summary: "Format code with oxfmt.",
		details: `SQL is not formatted (it is generated); nk-dev carries no Prettier.

Options:
  --check   Verify formatting without writing.`,
	},
	lint: {
		usage: "lint [...]",
		summary: "Lint with oxlint (extra args passed through, e.g. --fix).",
		details: "Runs oxlint with the shared config; extra args go to oxlint.",
		passthrough: "oxlint",
	},
	knip: {
		usage: "knip [...]",
		summary: "Find unused dependencies / exports / files with knip.",
		details: "Extra args go to knip.",
		passthrough: "knip",
	},
	migrations: {
		usage: "migrations [--check | --reseal | --ddl]",
		summary: "Guard the drizzle migration chain.",
		details: `Verifies that no applied migration's bytes changed, then seals
newly generated ones.

Options:
  --check    Verify without writing (CI).
  --reseal   Rewrite every hash (a deliberate squash).
  --ddl      List the DDL drizzle's snapshot cannot model.`,
	},
	"ast-grep": {
		usage: "ast-grep [...]",
		summary: "Structural search & rewrite of TS/TSX by AST pattern.",
		details: `Runs the ast-grep binary vendored by nk-dev; every arg goes to it,
so \`nk ast-grep run --help\` shows a subcommand's help. For large
mechanical refactors, see the codemod skill.`,
		passthrough: "ast-grep",
	},
	check: {
		usage: "check",
		summary: "The CI gate: lint, format, knip, guide import, migration seal.",
		details: `Runs every gate before failing so one does not hide another:
oxlint, oxfmt --check, knip (when configured), the agent-guide
import, the migration seal, and tailwind @source coverage.
Superseded deps are reported as a warning.`,
	},
	"type-check": {
		usage: "type-check [--cold]",
		summary: "next typegen && tsc --noEmit.",
		details: `Recovers automatically when generated types are damaged (e.g. a
killed dev server). Drops the incremental cache when the lockfile
changed since it was written, since a stale cache passes against
old .d.ts files.

Options:
  --cold   Always drop the incremental cache first.`,
	},
	clean: {
		usage: "clean",
		summary: "Remove regenerable build artifacts.",
		details: `Removes Next's generated types and TypeScript incremental caches.
Whatever owns an artifact rebuilds it on the next run.`,
	},
	test: {
		usage: "test [...]",
		summary: "vitest run (extra args passed through).",
		details: "Runs `vitest run`; extra args go to vitest.",
		passthrough: "vitest",
	},
	build: {
		usage: "build [...]",
		summary: "next build (extra args passed through).",
		details: "Runs `next build`; extra args go to it.",
		passthrough: "next build",
	},
};

/** Whether the args ask for help rather than a run. */
export function wantsHelp(args) {
	return args.includes("--help") || args.includes("-h");
}

/** `nk <command> --help`. */
export function commandHelp(name) {
	const c = COMMANDS[name];
	const tail = c.passthrough ? `\n\n${c.passthrough}'s own options follow.\n` : "";
	return `Usage: nk ${c.usage}\n\n${c.summary}\n\n${c.details}${tail}`;
}

/** `nk --help`. */
export function usage() {
	const width = Math.max(...Object.keys(COMMANDS).map((n) => n.length)) + 4;
	const lines = Object.entries(COMMANDS).map(
		([name, c]) => `  ${name.padEnd(width)}${c.summary}`,
	);
	return `nk — the nextkit CLI

Usage: nk <command> [options]

Commands:
${lines.join("\n")}

Run \`nk <command> --help\` for a command's options.

Code formats with oxfmt and lints with oxlint. SQL is not formatted (it's
generated); nk-dev carries no Prettier.`;
}
