import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { buildOpenApi, OPERATIONS } from "../src/api/openapi.ts";
import { buildRoutes } from "../src/api/routes.ts";

const spec = buildOpenApi() as {
  openapi: string;
  paths: Record<string, Record<string, { parameters: { name: string; in: string }[] }>>;
  components: { schemas: Record<string, unknown> };
};

describe("OpenAPI description", () => {
  it("documents exactly the routes the server serves", () => {
    const served = buildRoutes()
      .map((r) => `${r.method} ${r.path}`)
      .sort();
    const documented = OPERATIONS.filter((o) => o.path !== "/health")
      .map((o) => `${o.method} ${o.path}`)
      .sort();
    expect(documented).toEqual(served);
    expect(new Set(OPERATIONS.map((o) => o.operationId)).size).toBe(OPERATIONS.length);
  });

  it("is valid-looking OpenAPI 3.1 with every $ref resolvable and every path parameter declared", () => {
    expect(spec.openapi).toBe("3.1.0");
    const refs = [
      ...JSON.stringify(spec).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g),
    ].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThan(20);
    for (const ref of refs) expect(spec.components.schemas, ref).toHaveProperty(ref);
    for (const [path, ops] of Object.entries(spec.paths)) {
      const placeholders = [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
      for (const op of Object.values(ops)) {
        expect(op.parameters.filter((p) => p.in === "path").map((p) => p.name)).toEqual(
          placeholders,
        );
      }
    }
  });

  it("is committed up to date in docs/openapi.json (run `vp run --filter mirtd schema`)", () => {
    const committed = readFileSync(join(import.meta.dirname, "..", "docs", "openapi.json"), "utf8");
    expect(committed).toBe(`${JSON.stringify(spec, null, 2)}\n`);
  });
});
