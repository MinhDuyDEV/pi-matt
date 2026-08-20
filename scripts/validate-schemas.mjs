import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { readJson } from "./lib/common.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

for (const [schemaPath, dataPath] of [
  ["schemas/matt-core-lock.schema.json", "matt-core.lock.json"],
  ["schemas/capabilities-lock.schema.json", "capabilities.lock.json"],
]) {
  const schema = await readJson(join(packageRoot, schemaPath));
  const data = await readJson(join(packageRoot, dataPath));
  const validate = ajv.compile(schema);
  if (!validate(data)) {
    throw new Error(`${dataPath} failed ${schemaPath}:\n${ajv.errorsText(validate.errors, { separator: "\n" })}`);
  }
}

console.log("Lock schemas validated.");
