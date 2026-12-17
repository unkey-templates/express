import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

const app = createApp({ region: "test-region" });

describe("express template", () => {
  it("GET / returns 200 with the region", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ message: "Express on Unkey", region: "test-region" });
  });

  it("GET /healthz returns 200 ok", async () => {
    const res = await request(app).get("/healthz");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("POST /echo returns the JSON body", async () => {
    const res = await request(app).post("/echo").send({ hello: "unkey" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: { hello: "unkey" } });
  });

  it("unknown routes return a JSON 404", async () => {
    const res = await request(app).get("/nope");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "not_found" });
  });
});
