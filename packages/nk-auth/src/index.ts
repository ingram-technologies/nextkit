// Server entry — the Ingram Better Auth foundation. Browser re-exports live at
// "@ingram-tech/nk-auth/client" so importing the server presets never pulls in
// React. Focused subpaths (./jwt, ./organization, ./pool) let a site import
// only what it needs (e.g. avoid bcrypt when it doesn't use passwords).

export {
	assertAuthChainApplied,
	authMigrationsFolder,
	AUTH_MIGRATIONS_TABLE,
	type AuthChainCheckOptions,
	AuthChainNotAppliedError,
	AuthIdStrategyError,
} from "./chain.js";
export { type BackendJwtConfig, backendJwtOptions, verifyBackendJwt } from "./jwt.js";
export { base58Id, fromPrefixedId, toPrefixedId, uuidGenerateId } from "./id.js";
export { type AuthEnv, authEnv, authSecret, isConfigured } from "./keys.js";
export {
	type AuthEmailKind,
	type AuthEmailMessage,
	type AuthEmailUser,
	bcryptPassword,
	FORM_GATED_AUTH_PATHS,
	makeEmailSenders,
	makePasskeyOptions,
	type PasskeyConfig,
	passkeyOptionsForBaseUrl,
	type SendEmail,
} from "./options.js";
export {
	lastActiveOrganizationHooks,
	lastActiveOrganizationUserField,
	nkOrganizationDefaults,
} from "./organization.js";
export {
	CREDENTIAL_PROVIDER_ID,
	DEFAULT_MAX_PASSWORD_LENGTH,
	DEFAULT_MIN_PASSWORD_LENGTH,
	type PasswordPolicy,
	passwordSchema,
	type ResetPasswordError,
	type ResetPasswordErrorCode,
	validateNewPassword,
} from "./password.js";
export { revokeOnPasswordReset } from "./password-reset.js";
export { authBasePath } from "./paths.js";
export { createAuthPool } from "./pool.js";
export { sessionLifetime } from "./session-lifetime.js";
export {
	authOrganizationId,
	authUserId,
	encodeSessionIds,
	publicAuthIds,
	publicSessionIds,
	publicUserId,
	type SessionIds,
} from "./session-ids.js";
