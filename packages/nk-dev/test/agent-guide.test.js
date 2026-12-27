import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkAgentGuideImport, ensureGuideImport } from "../lib/agent-guide.js";

const IMPORT_LINE = "@./node_modules/@ingram-tech/nk-dev/guide.md";

describe("checkAgentGuideImport", () => {
	let dir;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "nk-"));
		mkdirSync(join(dir, ".git"));
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	const writePkg = (where, deps) =>
		writeFileSync(join(where, "package.json"), JSON.stringify(deps));

	it("is ok when there is no package.json", () => {
		expect(checkAgentGuideImport(dir).ok).toBe(true);
	});

	it("is ok when nk-dev is not a dependency", () => {
		writePkg(dir, { dependencies: { next: "16" } });
		expect(checkAgentGuideImport(dir).ok).toBe(true);
	});

	it("is ok when AGENTS.md imports the guide", () => {
		writePkg(dir, { devDependencies: { "@ingram-tech/nk-dev": "^0.31.0" } });
		writeFileSync(join(dir, "AGENTS.md"), `# Site\n\n${IMPORT_LINE}\n`);
		expect(checkAgentGuideImport(dir).ok).toBe(true);
	});

	it("is ok when AGENTS.md references the guide path directly", () => {
		writePkg(dir, { devDependencies: { "@ingram-tech/nk-dev": "^0.31.0" } });
		writeFileSync(
			join(dir, "AGENTS.md"),
			"# Site\n\nRead node_modules/@ingram-tech/nk-dev/guide.md for nk-* rules.\n",
		);
		expect(checkAgentGuideImport(dir).ok).toBe(true);
	});

	it("is ok when legacy CLAUDE.md imports the guide", () => {
		writePkg(dir, { dependencies: { "@ingram-tech/nk-dev": "^0.1.1" } });
		writeFileSync(join(dir, "CLAUDE.md"), `# Site\n\n${IMPORT_LINE}\n`);
		expect(checkAgentGuideImport(dir).ok).toBe(true);
	});

	it("enforces on a devDependency too", () => {
		writePkg(dir, { devDependencies: { "@ingram-tech/nk-dev": "^0.1.1" } });
		writeFileSync(join(dir, "CLAUDE.md"), `# Site\n\n${IMPORT_LINE}\n`);
		expect(checkAgentGuideImport(dir).ok).toBe(true);
	});

	it("fails when the dep is present but there is no AGENTS.md or CLAUDE.md", () => {
		writePkg(dir, { dependencies: { "@ingram-tech/nk-dev": "^0.1.1" } });
		const res = checkAgentGuideImport(dir);
		expect(res.ok).toBe(false);
		expect(res.reason).toMatch(/no AGENTS\.md/);
	});

	it("fails when AGENTS.md exists but lacks the guide reference", () => {
		writePkg(dir, { dependencies: { "@ingram-tech/nk-dev": "^0.1.1" } });
		writeFileSync(join(dir, "AGENTS.md"), "# Site\n\nNo import here.\n");
		const res = checkAgentGuideImport(dir);
		expect(res.ok).toBe(false);
		expect(res.reason).toMatch(/does not reference/);
	});

	it("finds AGENTS.md one level up for an app nested in a subdir", () => {
		writeFileSync(
			join(dir, "AGENTS.md"),
			"# Monorepo\n\n@./web/node_modules/@ingram-tech/nk-dev/guide.md\n",
		);
		const app = join(dir, "web");
		mkdirSync(app);
		writePkg(app, { dependencies: { "@ingram-tech/nk-dev": "^0.1.1" } });
		expect(checkAgentGuideImport(app).ok).toBe(true);
	});

	it("accepts the reference from an ancestor when a nearer AGENTS.md lacks it", () => {
		writeFileSync(join(dir, "AGENTS.md"), `# Monorepo\n\n${IMPORT_LINE}\n`);
		const app = join(dir, "api");
		mkdirSync(app);
		writePkg(app, { devDependencies: { "@ingram-tech/nk-dev": "^0.19.0" } });
		writeFileSync(join(app, "AGENTS.md"), "# API rules\n");
		expect(checkAgentGuideImport(app).ok).toBe(true);
	});

	it("accepts the import two levels up", () => {
		writeFileSync(join(dir, "AGENTS.md"), `# Monorepo\n\n${IMPORT_LINE}\n`);
		const app = join(dir, "apps", "api");
		mkdirSync(app, { recursive: true });
		writePkg(app, { devDependencies: { "@ingram-tech/nk-dev": "^0.19.0" } });
		expect(checkAgentGuideImport(app).ok).toBe(true);
	});

	it("fails when no guide file up to the repository root references the guide", () => {
		writeFileSync(join(dir, "AGENTS.md"), "# Monorepo\n");
		const app = join(dir, "api");
		mkdirSync(app);
		writePkg(app, { devDependencies: { "@ingram-tech/nk-dev": "^0.19.0" } });
		writeFileSync(join(app, "AGENTS.md"), "# API rules\n");
		const res = checkAgentGuideImport(app);
		expect(res.ok).toBe(false);
		expect(res.reason).toMatch(/does not reference/);
	});

	it("ignores a guide file above the repository root", () => {
		writeFileSync(join(dir, "AGENTS.md"), `# Outside\n\n${IMPORT_LINE}\n`);
		const repo = join(dir, "repo");
		mkdirSync(join(repo, ".git"), { recursive: true });
		writePkg(repo, { devDependencies: { "@ingram-tech/nk-dev": "^0.19.0" } });
		expect(checkAgentGuideImport(repo).ok).toBe(false);
	});
});

describe("ensureGuideImport", () => {
	let dir;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "nk-"));
		mkdirSync(join(dir, ".git"));
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	const imports = (file) => readFileSync(file, "utf8").split(IMPORT_LINE).length - 1;

	it("writes AGENTS.md with the import when none exists", () => {
		ensureGuideImport(dir);
		expect(imports(join(dir, "AGENTS.md"))).toBe(1);
	});

	it("appends the import once to AGENTS.md, keeping existing content", () => {
		writeFileSync(join(dir, "AGENTS.md"), "# Site\n\nHouse rules.\n");
		ensureGuideImport(dir);
		ensureGuideImport(dir);
		const body = readFileSync(join(dir, "AGENTS.md"), "utf8");
		expect(imports(join(dir, "AGENTS.md"))).toBe(1);
		expect(body).toContain("# Site\n\nHouse rules.");
	});

	it("appends to legacy CLAUDE.md when only CLAUDE.md exists", () => {
		writeFileSync(join(dir, "CLAUDE.md"), "# Site\n\nHouse rules.\n");
		ensureGuideImport(dir);
		ensureGuideImport(dir);
		expect(imports(join(dir, "CLAUDE.md"))).toBe(1);
	});

	it("adds nothing when an ancestor already references the guide", () => {
		writeFileSync(join(dir, "AGENTS.md"), `# Monorepo\n\n${IMPORT_LINE}\n`);
		const app = join(dir, "api");
		mkdirSync(app);
		writeFileSync(join(app, "AGENTS.md"), "# API rules\n");
		ensureGuideImport(app);
		expect(readFileSync(join(app, "AGENTS.md"), "utf8")).toBe("# API rules\n");
	});
});
