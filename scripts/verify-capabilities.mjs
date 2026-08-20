import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { capabilityPackages } from "./capabilities.config.mjs";
import { pathExists, readJson } from "./lib/common.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lock = await readJson(join(packageRoot, "capabilities.lock.json"));
if (lock.schemaVersion !== 1) throw new Error("Unsupported capabilities lock schema");
if (lock.piBaseline !== "0.84.2") throw new Error("Capabilities lock Pi baseline drift");
if (lock.defaultProfile !== "minimal" || lock.optionalPackagesEnabledByDefault !== false) {
  throw new Error("Phase 1 must keep every optional capability disabled by default");
}
if (!Array.isArray(lock.packages) || lock.packages.length !== capabilityPackages.length) {
  throw new Error(`Capabilities lock must contain exactly ${capabilityPackages.length} entries`);
}
const expectedById = new Map(capabilityPackages.map((entry) => [entry.id, entry]));
const seen = new Set();
for (const entry of lock.packages) {
  const expected = expectedById.get(entry.id);
  if (!expected) throw new Error(`Unknown capability entry: ${entry.id}`);
  if (seen.has(entry.id)) throw new Error(`Duplicate capability entry: ${entry.id}`);
  seen.add(entry.id);
  if (
    entry.npm?.name !== expected.name ||
    entry.npm?.version !== expected.version ||
    entry.npm?.spec !== `${expected.name}@${expected.version}`
  ) {
    throw new Error(`Exact npm version drift: ${entry.id}`);
  }
  if (!/^sha512-/.test(entry.npm.integrity ?? "")) throw new Error(`Missing npm integrity: ${entry.id}`);
  if (!/^[0-9a-f]{40}$/.test(entry.npm.shasum ?? "")) throw new Error(`Missing npm shasum: ${entry.id}`);
  if (entry.source?.repository !== expected.sourceRepository) throw new Error(`Source repository drift: ${entry.id}`);
  if (entry.source?.auditedCommit !== expected.auditedSourceCommit) throw new Error(`Audited commit drift: ${entry.id}`);
  if (!/^[0-9a-f]{40}$/.test(entry.source?.artifactCommit ?? "")) {
    throw new Error(`Artifact source commit is not exact: ${entry.id}`);
  }
  const expectedMatch = entry.source.artifactCommit === entry.source.auditedCommit ? "matches" : "differs";
  if (entry.source.sourceMatchesArtifact !== expectedMatch) {
    throw new Error(`Source/artifact status drift: ${entry.id}`);
  }
  if (entry.phase1State !== "disabled") throw new Error(`Optional package enabled in Phase 1: ${entry.id}`);
  const matrix = entry.compatibilityMatrix;
  if (
    matrix?.activation?.profile !== "minimal" ||
    matrix?.activation?.state !== "disabled" ||
    matrix?.pi?.length !== 1 ||
    matrix.pi[0]?.version !== "0.84.2" ||
    matrix.pi[0]?.status !== "unverified" ||
    JSON.stringify(matrix.node) !== JSON.stringify([
      { major: 22, status: "unverified" },
      { major: 24, status: "unverified" },
    ])
  ) {
    throw new Error(`Phase 1 compatibility matrix drift: ${entry.id}`);
  }
  const packed = entry.npm.packed;
  if (!packed || packed.fileCount !== packed.files?.length || packed.fileCount < 1) {
    throw new Error(`Packed inventory is incomplete: ${entry.id}`);
  }
  const filePaths = packed.files.map((file) => file.path);
  if (new Set(filePaths).size !== filePaths.length) throw new Error(`Duplicate packed path: ${entry.id}`);
  const licenseFiles = entry.packageMetadata?.licenseFiles;
  if (!Array.isArray(licenseFiles) || licenseFiles.some((path) => !filePaths.includes(path))) {
    throw new Error(`Packed license-file evidence is invalid: ${entry.id}`);
  }
  const expectedLicenseStatus = !entry.packageMetadata.license
    ? "unverified"
    : licenseFiles.length > 0
      ? "declared-and-file-present"
      : "declared-metadata-only";
  if (entry.packageMetadata.licenseStatus !== expectedLicenseStatus) {
    throw new Error(`License status drift: ${entry.id}`);
  }
  if (!Array.isArray(entry.observedSurface?.sideEffects) || entry.observedSurface.sideEffects.length === 0) {
    throw new Error(`Missing side-effect provenance: ${entry.id}`);
  }
  const curated = JSON.stringify({
    id: entry.id,
    capability: entry.capability,
    classification: entry.classification,
    futurePolicy: entry.futurePolicy,
    source: entry.source,
    observedSurface: entry.observedSurface,
  });
  if (/<[^>]+>|\b(?:TODO|TBD|CHANGEME)\b|placeholder/i.test(curated)) {
    throw new Error(`Placeholder-like curated provenance found: ${entry.id}`);
  }
}

const packageJson = await readJson(join(packageRoot, "package.json"));
const dependencyGroups = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
  "bundledDependencies",
];
const declaredDependencies = new Set(
  dependencyGroups.flatMap((group) => {
    const value = packageJson[group] ?? {};
    return Array.isArray(value) ? value : Object.keys(value);
  }),
);
for (const expected of capabilityPackages) {
  if (declaredDependencies.has(expected.name)) {
    throw new Error(`Optional capability package must not be declared by Phase 1: ${expected.name}`);
  }
}
if (!(await pathExists(join(packageRoot, "schemas", "capabilities-lock.schema.json")))) {
  throw new Error("Missing capabilities lock JSON schema");
}
console.log(`Capabilities lock verified: ${lock.packages.length} exact optional-package artifacts; all disabled.`);
