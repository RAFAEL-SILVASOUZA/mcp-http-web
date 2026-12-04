import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerWebTools } from "../tools/webTools.js";

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: "mcp-http-web-basic",
    version: "1.0.0",
  });

  registerWebTools(server);

  return server;
}
