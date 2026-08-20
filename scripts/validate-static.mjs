import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateCoreArtifacts } from "./lib/core.mjs";
import { pathExists, readJson, sha256File } from "./lib/common.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lock = await validateCoreArtifacts(packageRoot);
const packageJson = await readJson(join(packageRoot, "package.json"));
if (packageJson.engines?.node !== ">=22.19.0") {
  throw new Error("package.json must enforce the Pi 0.84.2 Node floor");
}
for (const lifecycle of ["preinstall", "install", "postinstall"]) {
  if (packageJson.scripts?.[lifecycle] !== undefined) {
    throw new Error(`Phase 1 must not define the ${lifecycle} lifecycle script`);
  }
}
for (const dependencyGroup of ["dependencies", "optionalDependencies", "bundledDependencies"]) {
  const value = packageJson[dependencyGroup];
  if (Array.isArray(value) ? value.length > 0 : Object.keys(value ?? {}).length > 0) {
    throw new Error(`Phase 1 package must not declare runtime ${dependencyGroup}`);
  }
}
if (packageJson.pi?.extensions?.length !== 1 || packageJson.pi.extensions[0] !== "./dist/extensions/index.js") {
  throw new Error("package.json must load the compiled Phase 1 extension");
}
if (packageJson.pi?.skills?.length !== 1 || packageJson.pi.skills[0] !== "./generated/skills") {
  throw new Error("package.json must load generated/skills and never vendor/");
}
const files = new Set(packageJson.files ?? []);
for (const required of [
  "dist/",
  "generated/",
  "matt-core.lock.json",
  "capabilities.lock.json",
  "schemas/",
  "licenses/",
  "LICENSE",
  "NOTICE",
  "README.md",
]) {
  if (!files.has(required)) throw new Error(`package.json files[] is missing ${required}`);
}
if (["vendor/", "scripts/", "src/", "tests/", "reports/", "docs/"].some((path) => files.has(path))) {
  throw new Error("Package tarball files[] contains a non-runtime source path");
}
for (const path of [
  "schemas/matt-core-lock.schema.json",
  "schemas/capabilities-lock.schema.json",
  "NOTICE",
  "LICENSE",
]) {
  if (!(await pathExists(join(packageRoot, path)))) throw new Error(`Missing required package artifact: ${path}`);
}
const notice = await readFile(join(packageRoot, "NOTICE"), "utf8");
if (!notice.includes("unofficial community adapter") || !notice.includes("copyright Matt Pocock")) {
  throw new Error("NOTICE is missing branding or Matt attribution");
}
if ((await sha256File(join(packageRoot, "licenses", "mattpocock-skills-LICENSE"))) !== lock.upstreamLicenseHash) {
  throw new Error("Packaged third-party license drift");
}
const impactReport = await readFile(join(packageRoot, "reports", "upstream-impact.md"), "utf8");
for (const section of [
  "## Provenance",
  "## Inventory",
  "## Compatibility triage signals",
  "## Script and executable inventory",
  "## Adapter targets",
]) {
  if (!impactReport.includes(section)) throw new Error(`Upstream impact report is missing ${section}`);
}
if (!impactReport.includes(lock.resolvedCommit) || !impactReport.includes(lock.upstreamLicenseHash)) {
  throw new Error("Upstream impact report provenance drift");
}
console.log(
  `Static validation passed: ${lock.inventory.promotedCount} skills ` +
    `(${lock.inventory.userInvoked} user/${lock.inventory.modelInvoked} model), ` +
    `${lock.inventory.promotedFileCount} upstream files.`,
);
