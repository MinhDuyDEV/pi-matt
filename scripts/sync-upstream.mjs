import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCoreArtifacts, readPackageVersion, validateCoreArtifacts } from "./lib/core.mjs";
import { pathExists } from "./lib/common.mjs";
import { checkoutExactRef, replaceManagedPaths } from "./lib/process.mjs";
import { upstream } from "./upstream.config.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const refIndex = process.argv.indexOf("--ref");
const requestedRef = refIndex >= 0 ? process.argv[refIndex + 1] : upstream.ref;
if (!requestedRef) throw new Error("--ref requires a value");
if (!/^[0-9a-f]{40}$/.test(requestedRef)) {
  throw new Error("Upstream sync requires an exact 40-character lowercase commit");
}

const checkoutRoot = await mkdtemp(join(tmpdir(), "pi-matt-upstream-"));
const stageRoot = join(packageRoot, `.pi-matt-sync-${process.pid}-${Date.now()}`);
let previousLock = null;
try {
  if (await pathExists(join(packageRoot, "matt-core.lock.json"))) {
    previousLock = JSON.parse(await readFile(join(packageRoot, "matt-core.lock.json"), "utf8"));
  }
  const { commit, sourceCommitDate } = await checkoutExactRef({
    repository: upstream.repository,
    ref: requestedRef,
    destination: checkoutRoot,
  });
  if (/^[0-9a-f]{40}$/.test(requestedRef) && commit !== requestedRef) {
    throw new Error(`Resolved commit ${commit} does not match requested exact commit ${requestedRef}`);
  }
  const packageVersion = await readPackageVersion(packageRoot);
  await buildCoreArtifacts({
    sourceRoot: checkoutRoot,
    outputRoot: stageRoot,
    requestedRef,
    resolvedCommit: commit,
    sourceCommitDate,
    packageVersion,
    previousLock,
  });
  await validateCoreArtifacts(stageRoot);
  await replaceManagedPaths({
    packageRoot,
    stageRoot,
    paths: [
      "vendor/mattpocock-skills",
      "generated",
      "matt-core.lock.json",
      "licenses/mattpocock-skills-LICENSE",
      "reports/upstream-impact.md",
    ],
  });
  const lock = await validateCoreArtifacts(packageRoot);
  console.log(
    `Synced ${lock.inventory.promotedCount} Matt skills at ${lock.resolvedCommit} ` +
      `(${lock.inventory.userInvoked} user/${lock.inventory.modelInvoked} model).`,
  );
} finally {
  await rm(checkoutRoot, { recursive: true, force: true });
  await rm(stageRoot, { recursive: true, force: true });
}
