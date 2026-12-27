import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import http from "node:http";
import { Server } from "socket.io";
import { createCommandManager } from "./services/commandManager.js";
import { registerSocketHandlers } from "./transport/socketHandlers.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "../..");

export async function startServer(options = {}) {
  const fallbackPath = options.configPath || process.env.TERMINAL_CONFIG_PATH;
  const configPaths = options.configPaths?.length ? options.configPaths : [fallbackPath].filter(Boolean);
  if (!configPaths.length) {
    throw new Error("A config file is required. Pass --config <file> or set TERMINAL_CONFIG_PATH.");
  }
  const defaultPort = Number(options.port || process.env.PORT || 3005);
  const defaultShell = process.platform === "win32" ? "powershell.exe" : (process.env.SHELL || "bash");
  const mcpToken = process.env.DEV_TERMINAL_HUB_TOKEN;
  if (options.mcp && !/^[A-Za-z0-9._~+/-]+=*$/.test(mcpToken || "")) {
    throw new Error("--mcp requires a valid bearer token in DEV_TERMINAL_HUB_TOKEN.");
  }

  const app = express();
  const server = http.createServer(app);
  const io = new Server(server);

  const manager = createCommandManager({
    io,
    configPaths,
    defaultShell,
  });

  if (options.mcp) {
    const { registerMcpEndpoint } = await import("./transport/mcp.js");
    registerMcpEndpoint(app, manager, { port: defaultPort, token: mcpToken });
  }
  app.post("/api/doctor/run", async (req, res) => {
    if (req.get("X-Dev-Doctor") !== "run") return res.sendStatus(400);
    res.json({ checks: await manager.runDoctor() });
  });
  app.use(express.static(path.join(rootDir, "public")));

  await manager.initialize();
  registerSocketHandlers(io, manager);

  const shutdown = async () => {
    await manager.shutdown();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  const host = options.mcp ? "127.0.0.1" : undefined;
  server.listen(defaultPort, host, () => {
    console.log(`Server running on http://${host || "localhost"}:${defaultPort}`);
    for (const configPath of manager.snapshot().configPaths) {
      console.log(`Using config file: ${configPath}`);
    }
    if (options.mcp) console.log(`MCP endpoint: http://${host}:${defaultPort}/mcp`);
  });
}
