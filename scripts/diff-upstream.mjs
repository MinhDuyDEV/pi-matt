import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCoreArtifacts, readPackageVersion } from "./lib/core.mjs";
import { pathExists } from "./lib/common.mjs";
import { checkoutExactRef } from "./lib/process.mjs";
import { upstream } from "./upstream.config.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const refIndex = process.argv.indexOf("--ref");
const outputIndex = process.argv.indexOf("--output");
const requestedRef = refIndex >= 0 ? process.argv[refIndex + 1] : upstream.ref;
const outputPath = outputIndex >= 0 ? process.argv[outputIndex + 1] : null;
if (!requestedRef) throw new Error("--ref requires a value");
if (!/^[0-9a-f]{40}$/.test(requestedRef)) {
  throw new Error("Upstream diff requires an exact 40-character lowercase commit");
}
if (outputIndex >= 0 && !outputPath) throw new Error("--output requires a value");

const checkoutRoot = await mkdtemp(join(tmpdir(), "pi-matt-diff-upstream-"));
const stageRoot = await mkdtemp(join(tmpdir(), "pi-matt-diff-stage-"));
try {
  const previousLock = (await pathExists(join(packageRoot, "matt-core.lock.json")))
    ? JSON.parse(await readFile(join(packageRoot, "matt-core.lock.json"), "utf8"))
    : null;
  const { commit, sourceCommitDate } = await checkoutExactRef({
    repository: upstream.repository,
    ref: requestedRef,
    destination: checkoutRoot,
  });
  await buildCoreArtifacts({
    sourceRoot: checkoutRoot,
    outputRoot: stageRoot,
    requestedRef,
    resolvedCommit: commit,
    sourceCommitDate,
    packageVersion: await readPackageVersion(packageRoot),
    previousLock,
    enforceAcceptedInventory: false,
  });
  const report = await readFile(join(stageRoot, "reports", "upstream-impact.md"), "utf8");
  if (outputPath) {
    const destination = resolve(packageRoot, outputPath);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, report, "utf8");
  } else {
    process.stdout.write(report);
  }
} finally {
  await rm(checkoutRoot, { recursive: true, force: true });
  await rm(stageRoot, { recursive: true, force: true });
}
