---
"@ingram-tech/nk-dev": minor
---

Toolchain refresh: oxfmt 0.80 (its breaking changes cover HTML and Vue files
only; TS/TSX output can shift slightly, so run `oxfmt --write .` once after
upgrading), oxlint 1.95, knip 6.49, jsdom 31 and `@testing-library/jest-dom` 8,
which requires Vitest 5.
