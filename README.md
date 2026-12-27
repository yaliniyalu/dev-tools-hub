# Dev Terminal Hub

A browser based manager for starting and controlling project commands through a web interface.

## Install in a project

From the project that should host the terminal:

```sh
npm install --save-dev <path-to-dev-terminal-hub>
```

The package includes `node-pty`, which builds a native module during installation. Install the dependencies with the same package manager used by the host project.

Create a config file in the host project's root. Pass its path explicitly with `--config`; the hub does not search the host project automatically. Paths in `defaultCwd` and command `cwd` values are relative to the config file's directory.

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

Run `npm run terminal-hub` and open <http://localhost:3005>. Set `PORT` to use another port. The CLI also accepts `--config <file>` and `--port <port>`.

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

For local development in this repository, run `npm install` and then `npm start`. This uses the repository-only `dev.config.json`.
