/**
 * Write the OpenAPI 3.1 description of the local API to docs/openapi.json.
 * Usage: vp run --filter mirtd schema   (a test fails if the committed file is out of date)
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOpenApi } from "../src/api/openapi.ts";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "openapi.json");
writeFileSync(out, `${JSON.stringify(buildOpenApi(), null, 2)}\n`);
console.log(`wrote ${out}`);
