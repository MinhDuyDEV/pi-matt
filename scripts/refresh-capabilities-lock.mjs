import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { capabilityPackages } from "./capabilities.config.mjs";
import { writeJson } from "./lib/common.mjs";
import { run } from "./lib/process.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputIndex = process.argv.indexOf("--output");
const auditedAtIndex = process.argv.indexOf("--audited-at");
const outputValue = outputIndex >= 0 ? process.argv[outputIndex + 1] : null;
const auditedAtValue = auditedAtIndex >= 0 ? process.argv[auditedAtIndex + 1] : null;
if (outputIndex >= 0 && !outputValue) throw new Error("--output requires a value");
if (auditedAtIndex >= 0 && !auditedAtValue) throw new Error("--audited-at requires a value");
const outputPath = outputValue ? resolve(packageRoot, outputValue) : join(packageRoot, "capabilities.lock.json");
const auditedAt = auditedAtValue ?? new Date().toISOString();
if (Number.isNaN(Date.parse(auditedAt))) throw new Error("--audited-at must be an ISO timestamp");

function repositoryUrl(repository) {
  if (typeof repository === "string") return repository;
  if (repository && typeof repository.url === "string") return repository.url;
  return null;
}

async function sourceCommitFromAttestation(url) {
  if (!url) return null;
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) return null;
  const payload = await response.json();
  for (const attestation of payload.attestations ?? []) {
    if (attestation.predicateType !== "https://slsa.dev/provenance/v1") continue;
    const encoded = attestation.bundle?.dsseEnvelope?.payload;
    if (typeof encoded !== "string") continue;
    const statement = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
    for (const dependency of statement.predicate?.buildDefinition?.resolvedDependencies ?? []) {
      const commit = dependency.digest?.gitCommit;
      if (typeof commit === "string" && /^[0-9a-f]{40}$/.test(commit)) return commit;
    }
  }
  return null;
}

const auditRoot = await mkdtemp(join(tmpdir(), "pi-matt-capabilities-"));
try {
  const packages = [];
  for (const spec of capabilityPackages) {
    const npmSpec = `${spec.name}@${spec.version}`;
    process.stderr.write(`Auditing ${npmSpec}\n`);
    const metadata = JSON.parse((await run("npm", ["view", npmSpec, "--json"], {
      timeoutMs: 60_000,
    })).stdout);
    const packResult = JSON.parse((await run(
      "npm",
      ["pack", npmSpec, "--dry-run", "--json", "--ignore-scripts"],
      { cwd: auditRoot, timeoutMs: 180_000 },
    )).stdout)[0];
    if (!packResult) throw new Error(`npm pack returned no result for ${npmSpec}`);

    let artifactSourceCommit =
      typeof metadata.gitHead === "string" && /^[0-9a-f]{40}$/.test(metadata.gitHead)
        ? metadata.gitHead
        : null;
    let artifactCommitEvidence = artifactSourceCommit ? "npm-gitHead" : "unverified";
    if (!artifactSourceCommit) {
      artifactSourceCommit = await sourceCommitFromAttestation(metadata.dist?.attestations?.url);
      if (artifactSourceCommit) artifactCommitEvidence = "npm-slsa-attestation";
    }
    const sourceMatchesArtifact = artifactSourceCommit === null
      ? "unverified"
      : artifactSourceCommit === spec.auditedSourceCommit
        ? "matches"
        : "differs";

    const packedFiles = [...(packResult.files ?? [])]
      .map((file) => ({ path: file.path, bytes: file.size, mode: file.mode }))
      .sort((a, b) => a.path.localeCompare(b.path));
    const licenseFiles = packedFiles
      .map((file) => file.path)
      .filter((path) => /(^|\/)(?:licen[cs]e|copying|notice)(?:\.|$)/i.test(path));
    const declaredLicense = typeof metadata.license === "string" ? metadata.license : null;
    const licenseStatus = declaredLicense === null
      ? "unverified"
      : licenseFiles.length > 0
        ? "declared-and-file-present"
        : "declared-metadata-only";

    packages.push({
      id: spec.id,
      capability: spec.capability,
      classification: spec.classification,
      phase1State: "disabled",
      futurePolicy: spec.futurePolicy,
      npm: {
        name: spec.name,
        version: spec.version,
        spec: npmSpec,
        integrity: metadata.dist?.integrity,
        shasum: metadata.dist?.shasum,
        tarball: metadata.dist?.tarball,
        registryGitHead: metadata.gitHead ?? null,
        attestationsUrl: metadata.dist?.attestations?.url ?? null,
        packed: {
          filename: packResult.filename,
          tarballBytes: packResult.size,
          unpackedBytes: packResult.unpackedSize,
          fileCount: packedFiles.length,
          files: packedFiles,
        },
      },
      source: {
        repository: spec.sourceRepository,
        ...(spec.sourceDirectory ? { directory: spec.sourceDirectory } : {}),
        registryRepository: repositoryUrl(metadata.repository),
        auditedCommit: spec.auditedSourceCommit,
        artifactCommit: artifactSourceCommit,
        artifactCommitEvidence,
        sourceMatchesArtifact,
      },
      packageMetadata: {
        license: declaredLicense,
        licenseStatus,
        licenseFiles,
        engines: metadata.engines ?? {},
        peerDependencies: metadata.peerDependencies ?? {},
        dependencies: metadata.dependencies ?? {},
        scripts: metadata.scripts ?? {},
        bin: metadata.bin ?? {},
        pi: metadata.pi ?? null,
      },
      compatibilityMatrix: {
        activation: { profile: "minimal", state: "disabled" },
        pi: [{ version: "0.84.2", status: "unverified" }],
        node: [
          { major: 22, status: "unverified" },
          { major: 24, status: "unverified" },
        ],
        evidence: "Package metadata and source were audited; optional-provider load and behavior are outside Phase 1.",
      },
      observedSurface: {
        tools: spec.tools,
        commands: spec.commands,
        flags: spec.flags,
        configPaths: spec.configPaths,
        environment: spec.environment,
        sideEffects: spec.sideEffects,
        ...(spec.expectedVersionOutput ? { expectedVersionOutput: spec.expectedVersionOutput } : {}),
        evidence: "static package/source audit; not enabled or behavior-smoked in Phase 1",
      },
      lastVerifiedAt: auditedAt,
    });
  }

  await writeJson(outputPath, {
    schemaVersion: 1,
    auditedAt,
    piBaseline: "0.84.2",
    defaultProfile: "minimal",
    optionalPackagesEnabledByDefault: false,
    packages,
  });
  console.log(`Wrote ${packages.length} exact capability provenance entries to ${outputPath}`);
} finally {
  await rm(auditRoot, { recursive: true, force: true });
}
