#!/usr/bin/env node
import { astGrep } from "../lib/ast-grep.js";
import { dev } from "../lib/dev.js";
import { doctor } from "../lib/doctor.js";
import { format } from "../lib/format.js";
import { COMMANDS, commandHelp, usage, wantsHelp } from "../lib/help.js";
import { init } from "../lib/init.js";
import { knip } from "../lib/knip.js";
import { migrations } from "../lib/migrations.js";
import { build, check, clean, lint, test, typeCheck } from "../lib/passthrough.js";

const [cmd, ...rest] = process.argv.slice(2);

// Help never runs a command (init writes files, doctor --fix edits them). A
// passthrough command prints its own help, then lets its tool list its flags.
if (cmd === "help" && rest[0] !== undefined) {
	if (!Object.hasOwn(COMMANDS, rest[0])) {
		console.error(`nk: unknown command "${rest[0]}"\n`);
		console.log(usage());
		process.exit(1);
	}
	console.log(commandHelp(rest[0]));
	process.exit(0);
}
if (cmd !== undefined && Object.hasOwn(COMMANDS, cmd) && wantsHelp(rest)) {
	console.log(commandHelp(cmd));
	if (!COMMANDS[cmd].passthrough) process.exit(0);
}

switch (cmd) {
	case "init":
		init();
		break;
	case "doctor":
		doctor(rest);
		break;
	case "dev":
		dev(rest);
		break;
	case "format":
		format({ check: rest.includes("--check") });
		break;
	case "lint":
		lint(rest);
		break;
	case "knip":
		knip(rest);
		break;
	case "migrations":
		migrations(rest);
		break;
	case "ast-grep":
		astGrep(rest);
		break;
	case "check":
		check();
		break;
	case "type-check":
		typeCheck(rest);
		break;
	case "clean":
		clean();
		break;
	case "test":
		test(rest);
		break;
	case "build":
		build(rest);
		break;
	case "help":
	case "--help":
	case "-h":
	case undefined:
		console.log(usage());
		break;
	default:
		console.error(`nk: unknown command "${cmd}"\n`);
		console.log(usage());
		process.exit(1);
}
