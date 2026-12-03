---
"@ingram-tech/nk-dev": minor
---

Every `nk` command takes `--help` (or `-h`, or `nk help <command>`) and prints its usage and options instead of running. Before, `nk init --help` scaffolded files and `nk doctor --fix --help` applied fixes. Commands that wrap a tool (`lint`, `knip`, `ast-grep`, `test`, `build`) print their own help, then the tool's.
