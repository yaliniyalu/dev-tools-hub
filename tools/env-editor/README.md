# Environment editor

A local browser tool for viewing and editing [dotenvx](https://dotenvx.com) encrypted `.env` files. It decrypts only in memory, encrypts with the file’s existing public key, and does not create or rotate keys.

The editor is a separate package under `tools/env-editor`. It is not part of the production deploy.

## Install

From the repository root:

```bash
pnpm install
```

`pnpm env:edit` builds the interface if it is out of date.

## Launch

```bash
pnpm env:edit
pnpm env:edit --file api/.env.production
pnpm env:edit --port 8787
pnpm env:edit --no-open
pnpm env:edit --idle-minutes 10
```

The same flags work in Windows PowerShell, Windows Command Prompt, Linux, and macOS. The project root is the nearest parent directory that contains `.git` or `pnpm-workspace.yaml`, so the command can be run from a package directory.

The process listens on `127.0.0.1` and a random port unless `--port` is set. It opens a browser unless `--no-open` is set. Close the session from the header, or stop the process with Ctrl+C.

## What it edits

The editor walks the project and lists dotenv files such as:

- `.env`
- `.env.production`
- `.env.development`
- `.env.staging`
- `.env.local`
- other `.env.*` files

It skips `node_modules`, `.git`, build output, `release` and `releases`, `.env.keys`, `.env.vault`, and example, template, or sample files. It does not follow directory symbolic links, and it will not open or save a file that is itself a symbolic link.

Files are grouped by their directory. A folder named `api` is labeled API. `.env.production` files are listed first. The labels are derived from folder names, so the tool is not tied to one product.

## Editing

1. Select a file.
2. Paste that file’s private key. Each file keeps its own key.
3. Edit in the raw editor or the structured table.
4. Press Ctrl+S or Cmd+S, review the masked change summary, then choose Encrypt & Save.

Encrypt & Save:

- keeps the existing `DOTENV_PUBLIC_KEY*` value
- encrypts variable values with that public key
- preserves comments and assignment order through the same `scan` / `upsert` operations dotenvx uses
- decrypts the result in memory and checks that it matches the editor
- refuses to write if any normal variable would remain plaintext
- refuses to write if the file changed on disk after it was opened
- replaces the file by renaming a temporary ciphertext file in the same directory

`*_PLAIN` variables stay plaintext. That is dotenvx’s own convention. The editor will not generate a key pair, write `.env.keys`, or change GitHub Actions secrets.

Saving a file you did not modify does not rewrite it.

## Security

- The server binds only to `127.0.0.1`.
- Every launch creates a new session token. API requests must send it and must come from `http://127.0.0.1:<port>`.
- Requests must use a loopback Host (`127.0.0.1`, `localhost`, or `[::1]`). A present Origin must be that same loopback URL. Embedded browsers that omit Origin are accepted because the session token is not stored in a cookie. `Sec-Fetch-Site` and forwarded-host headers are checked.
- Responses send `Cache-Control: no-store`, a restrictive Content-Security-Policy, `nosniff`, `no-referrer`, and `frame-ancestors 'none'`.
- Private keys and decrypted values are not written to browser storage, cookies, URLs, or server logs.
- There is no plaintext autosave and no plaintext backup file.
- Unlocked files lock after 10 minutes without input. Change that with `--idle-minutes`.
- Closing the session stops the local server.

### Encryption path

dotenvx 2.38 can decrypt a string with `parse` / `config`, but those APIs expand variables and can read `.env.keys` or `process.env`. `encrypt --stdout` and `decrypt --stdout` still read a file path, and a normal `encrypt` can create a new key in `.env.keys`.

This editor does not call those commands for day-to-day edits. It calls `@dotenvx/primitives` `encrypt`, `decrypt`, `derive`, `scan`, `upsert`, `remove`, and `sealed`. Those are the same functions `dotenvx encrypt --no-armor --no-native` uses, and they run on strings, so the original file is not decrypted in place and no plaintext temporary file is required.

Ciphertext is the unarmored `encrypted:` format. A file saved here can be decrypted with the matching private key and the dotenvx CLI:

```bash
DOTENV_PRIVATE_KEY_PRODUCTION="$ENV_PK_API" \
  pnpm exec dotenvx decrypt -f api/.env.production --no-armor --no-native
```


### Known limitations

- JavaScript and Node.js do not provide guaranteed memory erasure. Locking drops references and disposes the editor model; process memory, crash dumps, and swap can still retain data.
- The private key is sent to the local Node process for the official primitives calls. It is not stored on the session and it is not passed as a command-line argument.
- Monaco’s undo history holds the decrypted text until the file is locked or the view is destroyed.
- Double-quoted `\n` sequences are decoded by dotenvx when a value is rewritten. The saved value is semantically the same; the on-disk quoting can change for that value.
- Files with more than one distinct public key are rejected instead of guessing which key to use.
- A directory or file that is a symbolic link is ignored, including a link that stays inside the project.
- The theme choice is kept only for the current page. It is not stored in the browser.
- Windows can refuse to create the symbolic links used by the escape tests unless Developer Mode or an elevated shell is available. Path traversal is still rejected without that privilege.
- The session token is injected by `/session.js` so it is not placed in the address bar. Anything else running as your user can still connect to the local port.

## Tests

```bash
pnpm --dir tools/env-editor test
pnpm --dir tools/env-editor typecheck
pnpm --dir tools/env-editor build
```

The tests generate disposable keys and files. They do not read production private keys or production values.

## Use it in another repository

Build the installable package from this workspace root:

```sh
pnpm --filter env-editor pack
```

From the project whose environment files you want to edit, install the tarball and run the binary:

```sh
pnpm add -D "<workspace-path>/tools/env-editor/env-editor-1.0.0.tgz"
pnpm exec env-edit --no-open
```

You can add `"env:edit": "env-edit"` to the host project's scripts to launch with `pnpm env:edit`.

The editor discovers environment files from the host project root. Use `--root <directory>` to point it at a different project.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| Private key does not match | Use the key for that file. Keys are not interchangeable across apps. |
| Session expired | Unlock the file again, or restart `pnpm env:edit`. |
| File changed on disk | Reload, then save. The editor does not overwrite an external edit. |
| No public key | The editor will not create one. Encrypt the file with the project’s existing dotenvx flow first. |
| Port in use | Choose another port with `--port`. |
| Page has no session | Open the URL printed by `pnpm env:edit`. Do not serve this UI from another host. |
