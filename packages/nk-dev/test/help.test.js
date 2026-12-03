import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { COMMANDS } from "../lib/help.js";

const NK = resolve(import.meta.dirname, "../bin/nk.js");
// Passthrough commands also run their tool's --help, which needs it installed.
const OWN = Object.keys(COMMANDS).filter((name) => !COMMANDS[name].passthrough);

let cwd;
beforeEach(() => {
	cwd = mkdtempSync(join(tmpdir(), "nk-help-"));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

const nk = (...args) => spawnSync("node", [NK, ...args], { cwd, encoding: "utf8" });

describe("nk <command> --help", () => {
	// A help flag that fell through would run the command: init scaffolds
	// files, doctor --fix rewrites package.json.
	it.each(OWN)("%s prints its usage and runs nothing", (name) => {
		for (const flag of ["--help", "-h"]) {
			const res = nk(name, "--fix", flag);
			expect(res.status).toBe(0);
			expect(res.stdout).toMatch(new RegExp(`^Usage: nk ${name}\\b`));
			expect(readdirSync(cwd)).toEqual([]);
		}
	});

	it("nk help <command> matches nk <command> --help", () => {
		expect(nk("help", "doctor").stdout).toBe(nk("doctor", "--help").stdout);
	});

	it("nk help <unknown> fails", () => {
		expect(nk("help", "nope").status).toBe(1);
	});

	it("lists every command in nk --help", () => {
		const out = nk("--help").stdout;
		for (const name of Object.keys(COMMANDS)) expect(out).toContain(`  ${name} `);
	});
});
