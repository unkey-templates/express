import { createApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const app = createApp(config);

// Listen on 0.0.0.0 so the Unkey gateway can reach the container.
const server = app.listen(config.port, "0.0.0.0", () => {
  console.log(`listening on :${String(config.port)}`);
});

// Let in-flight requests finish when a new deployment replaces this instance.
function shutdown(signal: NodeJS.Signals): void {
  console.log(`${signal} received, closing server`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
