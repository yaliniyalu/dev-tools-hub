# Dev Terminal Tools

Install both tools from the workspace root with Node.js 22 or newer and pnpm 10.

```sh
pnpm install
pnpm start
pnpm env:edit
```

Run each launch command in its own terminal. `pnpm start` serves Dev Terminal Hub at <http://localhost:3005>. `pnpm env:edit` launches the browser editor for dotenvx-encrypted environment files.

- [Dev Terminal Hub](tools/dev-terminal-hub/README.md) lives in `tools/dev-terminal-hub`. Use that package path when installing it in another project.
- [Environment editor](tools/env-editor/README.md) lives in `tools/env-editor`. Its package exposes the `env-edit` command.
