# Dev Terminal Hub

A browser based manager for starting and controlling project commands through a web interface.

## Install in a project

From the project that should host the terminal:

```sh
pnpm add -D "<workspace-path>/tools/dev-terminal-hub"
```

The package includes `node-pty`, which builds a native module during installation. Install the dependencies with the same package manager used by the host project.

Create a config file in the host project and pass its path with `--config`. You can also set `TERMINAL_CONFIG_PATH` when launching without `--config`. Relative `defaultCwd` and command `cwd` paths resolve from the directory of the file that defines them.

```json
{
  "global": {
    "title": "My Project",
    "autoStartOnBoot": false,
    "bufferChars": 30000,
    "defaultCwd": ".",
    "defaultShell": "powershell.exe",
    "defaultEnv": {}
  },
  "commands": [
    {
      "id": "app",
      "name": "App",
      "command": "npm run dev",
      "autoStart": true,
      "cwd": ".",
      "env": {}
    }
  ]
}
```

Add a script to the host project's `package.json`:

```json
{
  "scripts": {
    "terminal-hub": "dev-terminal-hub --config ./config/dev-commands.json"
  }
}
```

Run `npm run terminal-hub` and open <http://localhost:3005>. Use `--port <port>` or set `PORT` to use another port.

## Shared and personal configs

Commit your shared config and put personal commands or settings in a sibling file with the same name ending in `.local.json`. For example, with `--config ./config/dev-commands.json`, the hub automatically loads `./config/dev-commands.local.json` if it exists. Add `*.local.json` to the host project's `.gitignore`.

Repeat `--config` to load additional files explicitly:

```sh
dev-terminal-hub --config ./config/dev-commands.json --config ./config/team-tools.json
```

Explicit files are required and load in the order given. The first file's optional local companion loads last when it hasn't already been listed. The hub adds commands from every file to the same dashboard and gives duplicate command IDs numeric suffixes. Later files override global settings they define, and `global.defaultEnv` merges by variable name. Commands that omit `cwd` use the resulting global default, which starts at the first config's directory.

The dashboard's reload button rereads all files and picks up newly added or removed local companions.

## Dev Doctor

Add a top-level `doctorChecks` array to your Hub config, reload the config, then open **Dev Doctor** and select **Run checks**. Shared and local config files can each contribute checks.

```json
{
  "doctorChecks": [
    { "type": "port", "name": "Frontend port before startup", "port": 5173 },
    { "type": "http", "name": "API readiness", "url": "http://127.0.0.1:3000/health" }
  ]
}
```

A `port` check tries to briefly bind the TCP port on loopback and wildcard addresses. Run it before starting the service that needs the port. An `http` check sends a GET to a configured loopback URL and passes on a 2xx response. It reports redirects and other non-2xx responses as failures and times out after three seconds. Use `localhost`, `127.0.0.1`, or `[::1]` for the host.

The workspace config includes a health check for the Fake Notification Gateway. Start the gateway from the Hub and run the check again to see it pass.

## Use the hub from an MCP agent

Add `--mcp` to the consuming project's hub script using the same config file as the browser UI.

```json
{
  "scripts": {
    "terminal-hub": "dev-terminal-hub --config ./config/dev-commands.json --mcp"
  }
}
```

Set `DEV_TERMINAL_HUB_TOKEN` to the same secret in the environments that launch the hub and the agent. Keep the token out of version control. You can generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Run `npm run terminal-hub`. In MCP mode the hub binds to `127.0.0.1`, the browser UI is at <http://127.0.0.1:3005>, and the MCP endpoint requires bearer authentication.

For Codex, add this to the consuming project's `.codex/config.toml` and open it as a trusted project. For another MCP client, register the same URL as a Streamable HTTP server and configure the same bearer token. Installing the npm package alone does not register the endpoint with agent clients. Give each concurrent hub its own port and use that port in the corresponding agent config.

```toml
[mcp_servers.dev_terminal_hub]
url = "http://127.0.0.1:3005/mcp"
bearer_token_env_var = "DEV_TERMINAL_HUB_TOKEN"
```

| Tool | Arguments | Behavior |
| --- | --- | --- |
| `list_commands` | None | Lists command IDs, names, statuses, PIDs, and last exit codes. |
| `read_console` | `id`, optional `max_chars` | Reads the latest retained console output with ANSI sequences removed. Defaults to 4,000 characters and accepts 1 to 20,000. |
| `start_command` | `id` | Starts a configured command. |
| `stop_command` | `id` | Stops a configured command and waits for it to exit. |
| `restart_command` | `id` | Stops a configured command if running, then starts it. |

The agent and browser share the same running processes and console buffer. Start the hub before connecting the agent.

For local development, run `pnpm install` and then `pnpm start` from the workspace root. This uses `tools/dev-terminal-hub/dev.config.json` and loads its sibling `dev.config.local.json` if present. The repository already ignores `*.local.json`.
