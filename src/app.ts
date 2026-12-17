import express, { type Express, type NextFunction, type Request, type Response } from "express";
import type { Config } from "./config.js";

export interface RootResponse {
  message: string;
  region: string;
  time: string;
}

export function createApp(config: Pick<Config, "region">): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  app.get("/", (_req: Request, res: Response<RootResponse>) => {
    res.json({ message: "Express on Unkey", region: config.region, time: new Date().toISOString() });
  });

  // Unkey's health check probes this. Keep it cheap: check the process, not your database.
  app.get("/healthz", (_req: Request, res: Response<{ status: "ok" }>) => {
    res.json({ status: "ok" });
  });

  app.post("/echo", (req: Request<object, unknown, unknown>, res: Response) => {
    res.json({ received: req.body });
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "not_found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    res.status(500).json({ error: "internal_error" });
  });

  return app;
}
