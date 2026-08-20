import assert from "node:assert/strict";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { readJson } from "../scripts/lib/common.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

for (const [schemaPath, dataPath] of [
  ["schemas/matt-core-lock.schema.json", "matt-core.lock.json"],
  ["schemas/capabilities-lock.schema.json", "capabilities.lock.json"],
]) {
  test(`${dataPath} validates against its committed schema`, async () => {
    const schema = await readJson(join(packageRoot, schemaPath));
    const data = await readJson(join(packageRoot, dataPath));
    const validate = ajv.compile(schema);
    assert.equal(validate(data), true, ajv.errorsText(validate.errors, { separator: "\n" }));
  });
}
