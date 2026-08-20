import { readFile, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildCoreArtifacts,
  readPackageVersion,
  validateCoreArtifacts,
  validateVendorSnapshot,
} from "./lib/core.mjs";
import { replaceManagedPaths } from "./lib/process.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const currentLock = await validateVendorSnapshot(packageRoot);
const stageRoot = join(packageRoot, `.pi-matt-generate-${process.pid}-${Date.now()}`);
try {
  const packageVersion = await readPackageVersion(packageRoot);
  await buildCoreArtifacts({
    sourceRoot: join(packageRoot, "vendor", "mattpocock-skills"),
    outputRoot: stageRoot,
    requestedRef: currentLock.requestedRef,
    resolvedCommit: currentLock.resolvedCommit,
    sourceCommitDate: currentLock.sourceCommitDate,
    packageVersion,
    previousLock: currentLock,
  });
  const candidateLock = JSON.parse(await readFile(join(stageRoot, "matt-core.lock.json"), "utf8"));
  if (
    candidateLock.promotedManifestHash !== currentLock.promotedManifestHash ||
    candidateLock.upstreamLicenseHash !== currentLock.upstreamLicenseHash
  ) {
    throw new Error("Vendor source drifted from matt-core.lock.json; run sync instead of generate");
  }
  await replaceManagedPaths({
    packageRoot,
    stageRoot,
    paths: [
      "generated",
      "matt-core.lock.json",
      "licenses/mattpocock-skills-LICENSE",
    ],
  });
  const lock = await validateCoreArtifacts(packageRoot);
  console.log(`Regenerated ${lock.inventory.promotedCount} skills byte-identically from vendor/.`);
} finally {
  await rm(stageRoot, { recursive: true, force: true });
}
