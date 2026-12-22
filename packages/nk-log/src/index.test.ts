import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger, defaultFormatError, resolveMinLevel } from "./index.js";

describe("resolveMinLevel", () => {
	it("reads LOG_LEVEL case-insensitively", () => {
		expect(resolveMinLevel({ LOG_LEVEL: "WARN" })).toBe("warn");
		expect(resolveMinLevel({ LOG_LEVEL: "debug", NODE_ENV: "production" })).toBe(
			"debug",
		);
	});

	it("falls back to info in production and debug otherwise", () => {
		expect(resolveMinLevel({ NODE_ENV: "production" })).toBe("info");
		expect(resolveMinLevel({ NODE_ENV: "development" })).toBe("debug");
		expect(resolveMinLevel({ LOG_LEVEL: "bogus", NODE_ENV: "production" })).toBe(
			"info",
		);
		expect(resolveMinLevel({ LOG_LEVEL: "constructor" })).toBe("debug");
		expect(resolveMinLevel(undefined)).toBe("debug");
	});
});

describe("defaultFormatError", () => {
	it("extracts messages from Errors, records with message, and scalars", () => {
		expect(defaultFormatError(new Error("boom"))).toBe("boom");
		expect(defaultFormatError({ message: "bad input" })).toBe("bad input");
		expect(defaultFormatError(42)).toBe("42");
	});
});

describe("createLogger", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("prefixes messages with the namespace and filters below minLevel", () => {
		const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const error = vi.spyOn(console, "error").mockImplementation(() => {});

		const logger = createLogger("sync", { minLevel: "warn" });
		logger.debug("ignored");
		logger.info("also ignored");
		logger.warn("slow", { ms: 500 });
		logger.error("failed", { error: new Error("timeout") });

		expect(debug).not.toHaveBeenCalled();
		expect(log).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalledWith("[sync]", "slow", { ms: 500 });
		expect(error).toHaveBeenCalledWith("[sync]", "failed", { error: "timeout" });
	});

	it("preserves string error context and supports custom formatError", () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const custom = createLogger("db", { formatError: () => "coded refusal" });

		custom.error("already string", { error: "raw text" });
		custom.error("object error", { error: new Error("sql") });

		expect(error).toHaveBeenNthCalledWith(1, "[db]", "already string", {
			error: "raw text",
		});
		expect(error).toHaveBeenNthCalledWith(2, "[db]", "object error", {
			error: "coded refusal",
		});
	});

	it("propagates namespace and options to child loggers", () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const root = createLogger("billing", {
			minLevel: "error",
			formatError: () => "formatted",
		});
		const child = root.child("stripe");

		child.info("filtered");
		child.error("failed", { error: new Error("x") });

		expect(log).not.toHaveBeenCalled();
		expect(error).toHaveBeenCalledWith("[billing:stripe]", "failed", {
			error: "formatted",
		});
	});
});
