import http from "node:http";
import pino from "pino";
import { register } from "./registry.js";

const logger = pino({ name: "metrics-server" });
let activeServer: http.Server | null = null;

export function createMetricsServer(): http.Server {
  const server = http.createServer(async (req, res) => {
    if (req.method === "GET" && req.url === "/metrics") {
      try {
        const metrics = await register.metrics();
        res.writeHead(200, { "Content-Type": register.contentType });
        res.end(metrics);
      } catch (error) {
        logger.error({ err: error }, "Failed to generate Prometheus metrics");
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("Internal Server Error\n");
      }
      return;
    }

    if (req.method === "GET" && (req.url === "/healthz" || req.url === "/health")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }));
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found\n");
  });

  return server;
}

export async function startMetricsServer(port = 9464): Promise<http.Server> {
  if (activeServer) {
    return activeServer;
  }

  const server = createMetricsServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "0.0.0.0", () => {
      server.removeListener("error", reject);
      logger.info({ port }, "Prometheus metrics server listening");
      resolve();
    });
  });

  activeServer = server;
  return server;
}

export async function stopMetricsServer(): Promise<void> {
  if (!activeServer) return;
  const server = activeServer;
  activeServer = null;

  await new Promise<void>((resolve) => {
    server.close((err) => {
      if (err) {
        logger.warn({ err }, "Error while closing metrics server");
      } else {
        logger.info("Prometheus metrics server stopped");
      }
      resolve();
    });
  });
}
