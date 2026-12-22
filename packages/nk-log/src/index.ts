export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogContext = Record<string, unknown>;

export interface Logger {
	debug: (message: string, context?: LogContext) => void;
	info: (message: string, context?: LogContext) => void;
	warn: (message: string, context?: LogContext) => void;
	error: (message: string, context?: LogContext) => void;
	child: (subNamespace: string) => Logger;
}

export interface CreateLoggerOptions {
	/** Minimum level to emit. Defaults to `LOG_LEVEL`, then `info` in production and `debug` otherwise. */
	minLevel?: LogLevel;
	/** Format a non-string `context.error` value before logging. Defaults to `defaultFormatError`. */
	formatError?: (error: unknown) => string;
}

const LOG_LEVELS: Record<LogLevel, number> = {
	debug: 0,
	info: 1,
	warn: 2,
	error: 3,
};

const CONSOLE_METHODS: Record<LogLevel, "debug" | "log" | "warn" | "error"> = {
	debug: "debug",
	info: "log",
	warn: "warn",
	error: "error",
};

const isLogLevel = (value: string): value is LogLevel => value in LOG_LEVELS;

/**
 * Default error formatter: unwraps nested `cause` on driver/ORM wrapper errors
 * when an `Error` carries one (only if the wrapper has a `cause` Error/record),
 * otherwise reads `error.message` or stringifies.
 */
export function defaultFormatError(error: unknown): string {
	if (error instanceof Error) return error.message;
	if (
		typeof error === "object" &&
		error !== null &&
		"message" in error &&
		typeof error.message === "string"
	) {
		return error.message;
	}
	return String(error);
}

/** Resolve the effective minimum log level from env (`LOG_LEVEL`, `NODE_ENV`). */
export function resolveMinLevel(
	env: Record<string, string | undefined> | undefined = typeof process === "undefined"
		? undefined
		: process.env,
): LogLevel {
	const raw = env?.LOG_LEVEL?.toLowerCase();
	if (raw && isLogLevel(raw)) return raw;
	return env?.NODE_ENV === "production" ? "info" : "debug";
}

function normalizeContext(
	context: LogContext,
	formatError: (error: unknown) => string,
): LogContext {
	if (!("error" in context)) return context;
	const err = context.error;
	if (typeof err === "string") return context;
	return {
		...context,
		error: formatError(err),
	};
}

/**
 * Create a namespaced logger that emits `[namespace] message` (and optional
 * structured context) to the matching `console` method, filtered by log level
 * and with `context.error` normalized to a readable string.
 */
export function createLogger(namespace: string, options?: CreateLoggerOptions): Logger {
	const threshold = LOG_LEVELS[options?.minLevel ?? resolveMinLevel()];
	const formatError = options?.formatError ?? defaultFormatError;

	const emit = (level: LogLevel, message: string, context?: LogContext): void => {
		if (LOG_LEVELS[level] < threshold) return;
		const method = CONSOLE_METHODS[level];
		if (context) {
			console[method](
				`[${namespace}]`,
				message,
				normalizeContext(context, formatError),
			);
		} else {
			console[method](`[${namespace}]`, message);
		}
	};

	return {
		debug: (message, context) => emit("debug", message, context),
		info: (message, context) => emit("info", message, context),
		warn: (message, context) => emit("warn", message, context),
		error: (message, context) => emit("error", message, context),
		child: (subNamespace) => createLogger(`${namespace}:${subNamespace}`, options),
	};
}
