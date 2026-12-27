# Dev Terminal Tools

Install the tools from the workspace root with Node.js 22 or newer and pnpm 10.

```sh
pnpm install
pnpm start
pnpm env:edit
pnpm notifications:fake
```

Run each launch command in its own terminal. `pnpm start` serves Dev Terminal Hub at <http://localhost:3005>. `pnpm env:edit` launches the browser editor for dotenvx-encrypted environment files.

- [Dev Terminal Hub](tools/dev-terminal-hub/README.md) lives in `tools/dev-terminal-hub`. Use that package path when installing it in another project.
- [Environment editor](tools/env-editor/README.md) lives in `tools/env-editor`. Its package exposes the `env-edit` command.
- [Fake Notification Gateway](tools/notification-gateway/README.md) captures SMS and push requests in a browser inbox at <http://127.0.0.1:3006>. Run `pnpm notifications:fake` or start it from Dev Terminal Hub.
