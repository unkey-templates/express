import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("defaults to port 8080 and region local", () => {
    expect(loadConfig({})).toEqual({ port: 8080, region: "local" });
  });

  it("reads PORT and UNKEY_REGION", () => {
    expect(loadConfig({ PORT: "3000", UNKEY_REGION: "us-east-1" })).toEqual({ port: 3000, region: "us-east-1" });
  });

  it("rejects an invalid PORT", () => {
    expect(() => loadConfig({ PORT: "abc" })).toThrow(/PORT/);
  });
});
