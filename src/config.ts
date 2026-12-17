export interface Config {
  port: number;
  region: string;
}

const DEFAULT_PORT = 8080;

/** Reads runtime config from the environment. Unkey sets PORT (8080 by default) and UNKEY_REGION. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const raw = env.PORT ?? String(DEFAULT_PORT);
  const port = Number.parseInt(raw, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be an integer between 1 and 65535, got "${raw}"`);
  }
  return { port, region: env.UNKEY_REGION ?? "local" };
}
