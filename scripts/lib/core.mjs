import { readFile, mkdir, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import YAML from "yaml";
import {
  assertContained,
  compareTrees,
  copyTree,
  normalizeRelativePath,
  pathExists,
  readJson,
  sha256,
  sha256File,
  snapshotTree,
  stableJson,
  toPosix,
  writeJson,
} from "./common.mjs";

export const CORE_SCHEMA_VERSION = 1;
export const CATALOG_SCHEMA_VERSION = 1;
export const COMPATIBILITY_SCHEMA_VERSION = 1;
export const PI_BASELINE = "0.84.2";
export const UPSTREAM_REPOSITORY = "https://github.com/mattpocock/skills";
export const UPSTREAM_REF = "885e2ca4d842d139e9aef4e48d366c63cb1b8013";
export const EXPECTED_PROMOTED_COUNT = 25;
export const EXPECTED_USER_COUNT = 14;
export const EXPECTED_MODEL_COUNT = 11;

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ADAPTER_START = "<!-- pi-matt-adapter:start -->";
const ADAPTER_END = "<!-- pi-matt-adapter:end -->";
const SKILL_FRONTMATTER_KEYS = new Set([
  "name",
  "description",
  "disable-model-invocation",
  "argument-hint",
]);
const SIDECAR_KEYS = new Set(["interface", "policy"]);
const SIDECAR_INTERFACE_KEYS = new Set(["display_name", "short_description"]);
const SIDECAR_POLICY_KEYS = new Set(["allow_implicit_invocation"]);

function asObject(value, label) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value;
}

export function parseSkillDocument(content, path) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) throw new Error(`Missing YAML frontmatter in ${path}`);
  const frontmatter = asObject(YAML.parse(match[1]) ?? {}, `frontmatter in ${path}`);
  for (const key of Object.keys(frontmatter)) {
    if (!SKILL_FRONTMATTER_KEYS.has(key)) throw new Error(`Unknown frontmatter key in ${path}: ${key}`);
  }
  const name = frontmatter.name;
  const description = frontmatter.description;
  if (typeof name !== "string" || !NAME_PATTERN.test(name) || name.length > 64) {
    throw new Error(`Invalid skill name in ${path}: ${String(name)}`);
  }
  if (typeof description !== "string" || description.trim() === "" || description.length > 1024) {
    throw new Error(`Invalid skill description in ${path}`);
  }
  const disableModelInvocation = frontmatter["disable-model-invocation"];
  if (disableModelInvocation !== undefined && typeof disableModelInvocation !== "boolean") {
    throw new Error(`disable-model-invocation must be boolean in ${path}`);
  }
  const argumentHint = frontmatter["argument-hint"];
  if (
    argumentHint !== undefined &&
    (typeof argumentHint !== "string" || argumentHint.trim() === "" || argumentHint.length > 1024)
  ) {
    throw new Error(`argument-hint must be a non-empty string of at most 1024 characters in ${path}`);
  }
  return {
    name,
    description,
    invocation: disableModelInvocation === true ? "user" : "model",
    argumentHint,
    frontmatter,
    body: content.slice(match[0].length),
  };
}

async function parseSidecar(path, invocation) {
  if (!(await pathExists(path))) throw new Error(`Missing agents/openai.yaml: ${path}`);
  const sidecar = asObject(YAML.parse(await readFile(path, "utf8")) ?? {}, path);
  for (const key of Object.keys(sidecar)) {
    if (!SIDECAR_KEYS.has(key)) throw new Error(`Unknown OpenAI sidecar key in ${path}: ${key}`);
  }
  const interfaceMetadata = asObject(sidecar.interface, `${path} interface`);
  for (const key of Object.keys(interfaceMetadata)) {
    if (!SIDECAR_INTERFACE_KEYS.has(key)) throw new Error(`Unknown OpenAI interface key in ${path}: ${key}`);
  }
  for (const key of SIDECAR_INTERFACE_KEYS) {
    const value = interfaceMetadata[key];
    if (typeof value !== "string" || value.trim() === "" || value.length > 1024) {
      throw new Error(`OpenAI sidecar interface.${key} must be a non-empty string in ${path}`);
    }
  }
  const policy = sidecar.policy === undefined ? undefined : asObject(sidecar.policy, `${path} policy`);
  for (const key of Object.keys(policy ?? {})) {
    if (!SIDECAR_POLICY_KEYS.has(key)) throw new Error(`Unknown OpenAI policy key in ${path}: ${key}`);
  }
  const allowImplicit = policy?.allow_implicit_invocation;
  if (allowImplicit !== undefined && typeof allowImplicit !== "boolean") {
    throw new Error(`policy.allow_implicit_invocation must be boolean in ${path}`);
  }
  if (invocation === "user" && allowImplicit !== false) {
    throw new Error(`User-invoked skill must set policy.allow_implicit_invocation: false in ${path}`);
  }
  if (invocation === "model" && allowImplicit !== undefined) {
    throw new Error(`Model-invoked skill must omit policy.allow_implicit_invocation in ${path}`);
  }
  return { allowImplicitInvocation: allowImplicit ?? null };
}

function stripTargetDecoration(raw) {
  let target = raw.trim();
  if (target.startsWith("<") && target.endsWith(">")) target = target.slice(1, -1);
  const titleMatch = target.match(/^(\S+)(?:\s+["'][^"']*["'])$/);
  if (titleMatch) target = titleMatch[1];
  target = target.replace(/[),.;:]+$/, "");
  return target;
}

function isExternalReference(target) {
  return (
    target === "" ||
    target.startsWith("#") ||
    target.startsWith("/") ||
    target.startsWith("~") ||
    target.startsWith("$") ||
    target.startsWith("{") ||
    /^[a-z][a-z0-9+.-]*:/i.test(target)
  );
}

function decodeReference(target) {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

function isPlaceholderReference(target) {
  const normalized = target.trim().toLowerCase();
  return normalized === "link" || /<[^>]+>/.test(normalized);
}

function stripFencedCode(content) {
  let fence = null;
  return content.split("\n").map((line) => {
    const match = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence === null) {
      if (match) {
        fence = { character: match[1][0], length: match[1].length };
        return "";
      }
      return line;
    }
    if (match && match[1][0] === fence.character && match[1].length >= fence.length) {
      fence = null;
    }
    return "";
  }).join("\n");
}

export async function validateRelativeReferences(skillRoot) {
  const snapshot = await snapshotTree(skillRoot);
  const markdownFiles = snapshot.files.filter((file) => file.path.endsWith(".md"));
  const failures = [];

  for (const file of markdownFiles) {
    const absolute = join(skillRoot, file.path);
    const content = await readFile(absolute, "utf8");
    const scannableContent = stripFencedCode(content);
    const candidates = [];
    const markdownLink = /!?\[[^\]]*\]\(([^)]+)\)/g;
    const htmlLink = /\b(?:href|src)=["']([^"']+)["']/gi;
    const managedPath = /(?:^|[\s"'`(])((?:\.\/)?(?:scripts|references|assets)\/[A-Za-z0-9._@%+~\/-]+)/gm;

    for (const match of scannableContent.matchAll(markdownLink)) {
      candidates.push({ target: match[1], base: dirname(absolute), source: file.path });
    }
    for (const match of scannableContent.matchAll(htmlLink)) {
      candidates.push({ target: match[1], base: dirname(absolute), source: file.path });
    }
    for (const match of content.matchAll(managedPath)) {
      candidates.push({ target: match[1], base: skillRoot, source: file.path });
    }

    for (const candidate of candidates) {
      let target = stripTargetDecoration(candidate.target);
      if (isExternalReference(target) || isPlaceholderReference(target) || /[*{}]/.test(target)) continue;
      target = decodeReference(target.split("#", 1)[0].split("?", 1)[0]);
      if (!target) continue;
      const resolved = resolve(candidate.base, target);
      try {
        assertContained(skillRoot, resolved, `reference from ${candidate.source}`);
      } catch (error) {
        failures.push(error.message);
        continue;
      }
      if (!(await pathExists(resolved))) {
        failures.push(`Missing relative reference from ${candidate.source}: ${target}`);
      }
    }
  }

  if (failures.length > 0) {
    throw new Error(`Relative reference validation failed in ${skillRoot}:\n- ${[...new Set(failures)].join("\n- ")}`);
  }
}

function scanCompatibilitySignals(content) {
  const slashReferences = [...content.matchAll(/`\/([a-z][a-z0-9-]*)/g)].map((match) => match[1]);
  return {
    callsSkillTool: /Call the Skill tool/i.test(content),
    callsSkillToolTwice: /Call the Skill tool twice/i.test(content),
    bareSlashReferences: [...new Set(slashReferences)].sort(),
    delegation: {
      subagent: /\bsub-?agents?\b/i.test(content),
      background: /\bbackground agent\b/i.test(content),
      worktree: /\bworktrees?\b/i.test(content),
    },
    sideEffects: {
      gitCommit: /\bgit commit\b|\bcommit the changes\b/i.test(content),
      gitPush: /\bgit push\b|\bpush the branch\b/i.test(content),
      secrets: /\.env|\bsecrets?\b|\bcredentials?\b/i.test(content),
      tracker: /\bgh\b|\bglab\b|issue tracker|pull request|merge request/i.test(content),
      browser: /\bopen\b.*html|xdg-open|start .*\.html|browser/i.test(content),
      fileWrite: /\b(?:write|create|update|edit|delete|remove)\b.{0,40}\b(?:file|directory|folder|document|artifact)\b/i.test(content),
      network: /\b(?:curl|wget|fetch|http(?:s)?|network|api)\b/i.test(content),
    },
  };
}

async function inspectPromotedSkills(sourceRoot, manifest) {
  if (!Array.isArray(manifest.skills)) throw new Error("Upstream plugin manifest must contain skills[]");
  const normalizedPaths = manifest.skills.map((entry, index) =>
    normalizeRelativePath(entry, `plugin.json skills[${index}]`),
  );
  if (new Set(normalizedPaths).size !== normalizedPaths.length) {
    throw new Error("Upstream plugin manifest contains duplicate promoted paths");
  }

  const skills = [];
  for (let manifestIndex = 0; manifestIndex < normalizedPaths.length; manifestIndex += 1) {
    const upstreamPath = normalizedPaths[manifestIndex];
    if (!upstreamPath.startsWith("skills/")) {
      throw new Error(`Promoted path must stay below skills/: ${upstreamPath}`);
    }
    const skillRoot = assertContained(sourceRoot, join(sourceRoot, upstreamPath), "promoted skill path");
    if (!(await pathExists(skillRoot))) throw new Error(`Missing promoted skill directory: ${upstreamPath}`);
    const skillDocumentPath = join(skillRoot, "SKILL.md");
    const content = await readFile(skillDocumentPath, "utf8");
    const parsed = parseSkillDocument(content, skillDocumentPath);
    const directoryName = basename(upstreamPath);
    if (directoryName !== parsed.name) {
      throw new Error(`Skill directory/name mismatch: ${upstreamPath} declares ${parsed.name}`);
    }
    const sidecarPath = join(skillRoot, "agents", "openai.yaml");
    const sidecar = await parseSidecar(sidecarPath, parsed.invocation);
    await validateRelativeReferences(skillRoot);
    const snapshot = await snapshotTree(skillRoot);

    skills.push({
      manifestIndex,
      name: parsed.name,
      description: parsed.description,
      invocation: parsed.invocation,
      ...(parsed.argumentHint ? { argumentHint: parsed.argumentHint } : {}),
      directoryName,
      directoryNameMatches: directoryName === parsed.name,
      upstreamPath,
      generatedPath: `generated/skills/${parsed.name}/SKILL.md`,
      sidecarPath: `${upstreamPath}/agents/openai.yaml`,
      sidecarPolicy: sidecar,
      upstreamHash: snapshot.hash,
      upstreamFiles: snapshot.files,
      adapterIds: [],
      signals: scanCompatibilitySignals(content),
    });
  }

  const names = skills.map((skill) => skill.name);
  if (new Set(names).size !== names.length) throw new Error("Promoted skill names must be unique");
  return skills;
}

async function copyPromotedSource(sourceRoot, vendorRoot, skills, upstreamMetadata) {
  await rm(vendorRoot, { recursive: true, force: true });
  await mkdir(join(vendorRoot, ".claude-plugin"), { recursive: true });
  await mkdir(join(vendorRoot, ".agents"), { recursive: true });
  await writeFile(
    join(vendorRoot, ".claude-plugin", "plugin.json"),
    await readFile(join(sourceRoot, ".claude-plugin", "plugin.json")),
  );
  if (await pathExists(join(sourceRoot, ".agents", "invocation.md"))) {
    await writeFile(
      join(vendorRoot, ".agents", "invocation.md"),
      await readFile(join(sourceRoot, ".agents", "invocation.md")),
    );
  }
  await writeFile(join(vendorRoot, "LICENSE"), await readFile(join(sourceRoot, "LICENSE")));
  for (const skill of skills) {
    await copyTree(join(sourceRoot, skill.upstreamPath), join(vendorRoot, skill.upstreamPath));
  }
  await writeJson(join(vendorRoot, "UPSTREAM.json"), upstreamMetadata);
}

function catalogEntry(skill) {
  return {
    manifestIndex: skill.manifestIndex,
    name: skill.name,
    description: skill.description,
    invocation: skill.invocation,
    ...(skill.argumentHint ? { argumentHint: skill.argumentHint } : {}),
    upstreamPath: skill.upstreamPath,
    generatedPath: skill.generatedPath,
    baseDir: dirname(skill.generatedPath),
    upstreamHash: skill.upstreamHash,
    generatedHash: skill.generatedHash,
    adapterIds: skill.adapterIds,
  };
}

export async function generateFromVendor({ packageRoot, outputRoot, coreMetadata }) {
  const vendorRoot = join(packageRoot, "vendor", "mattpocock-skills");
  const manifestPath = join(vendorRoot, ".claude-plugin", "plugin.json");
  const manifest = await readJson(manifestPath);
  const inspected = await inspectPromotedSkills(vendorRoot, manifest);
  const generatedRoot = join(outputRoot, "generated");
  await rm(generatedRoot, { recursive: true, force: true });
  await mkdir(join(generatedRoot, "skills"), { recursive: true });

  const generatedSkills = [];
  for (const skill of inspected) {
    const destination = join(generatedRoot, "skills", skill.name);
    await copyTree(join(vendorRoot, skill.upstreamPath), destination);
    const generatedSnapshot = await snapshotTree(destination);
    generatedSkills.push({
      ...skill,
      generatedHash: generatedSnapshot.hash,
      generatedFiles: generatedSnapshot.files,
    });
  }

  const counts = {
    promotedCount: generatedSkills.length,
    userInvoked: generatedSkills.filter((skill) => skill.invocation === "user").length,
    modelInvoked: generatedSkills.filter((skill) => skill.invocation === "model").length,
  };
  const catalog = {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    source: {
      repository: coreMetadata.repository,
      requestedRef: coreMetadata.requestedRef,
      resolvedCommit: coreMetadata.resolvedCommit,
      upstreamVersion: coreMetadata.upstreamVersion,
      promotedManifestHash: coreMetadata.promotedManifestHash,
    },
    counts,
    skills: generatedSkills.map(catalogEntry),
  };
  const compatibility = {
    schemaVersion: COMPATIBILITY_SCHEMA_VERSION,
    sourceCommit: coreMetadata.resolvedCommit,
    claim: "Phase 1 verifies reproducible packaging only; runtime compatibility is not yet claimed.",
    adaptersApplied: [],
    skills: generatedSkills.map((skill) => ({
      name: skill.name,
      invocation: skill.invocation,
      generation: "byte-identical-copy",
      runtimeStatus: "unverified",
      signals: skill.signals,
    })),
  };
  await writeJson(join(generatedRoot, "catalog.json"), catalog);
  await writeJson(join(generatedRoot, "compatibility.json"), compatibility);
  return { generatedSkills, catalog, compatibility, counts };
}

function signalChangeLabels(previous, next) {
  const labels = [];
  if (previous.callsSkillTool !== next.callsSkillTool || previous.callsSkillToolTwice !== next.callsSkillToolTwice) {
    labels.push("Skill-tool calls");
  }
  if (stableJson(previous.bareSlashReferences) !== stableJson(next.bareSlashReferences)) {
    labels.push("slash references");
  }
  if (stableJson(previous.delegation) !== stableJson(next.delegation)) {
    labels.push("delegation assumptions");
  }
  if (stableJson(previous.sideEffects) !== stableJson(next.sideEffects)) {
    labels.push("side-effect assumptions");
  }
  return labels;
}

function fileChangeLabels(previous, next) {
  const previousFiles = new Map(previous.upstreamFiles.map((file) => [file.path, file]));
  const nextFiles = new Map(next.upstreamFiles.map((file) => [file.path, file]));
  const added = [...nextFiles.keys()].filter((path) => !previousFiles.has(path));
  const removed = [...previousFiles.keys()].filter((path) => !nextFiles.has(path));
  const executable = [...new Set([...previousFiles.keys(), ...nextFiles.keys()])].filter((path) => {
    const before = previousFiles.get(path);
    const after = nextFiles.get(path);
    return (before?.mode !== after?.mode && (before?.mode === "0755" || after?.mode === "0755")) ||
      ((!before || !after || before.hash !== after.hash) && /(^|\/)(?:scripts?\/|[^/]+\.(?:sh|bash|js|mjs|cjs|ts))$/i.test(path));
  });
  const labels = [];
  if (added.length > 0) labels.push(`files added [${added.join(", ")}]`);
  if (removed.length > 0) labels.push(`files removed [${removed.join(", ")}]`);
  if (executable.length > 0) labels.push(`script/executable drift [${executable.join(", ")}]`);
  return labels;
}

function buildImpactReport(previousLock, nextLock, compatibility) {
  const previousByName = new Map((previousLock?.skills ?? []).map((skill) => [skill.name, skill]));
  const nextByName = new Map(nextLock.skills.map((skill) => [skill.name, skill]));
  const added = [...nextByName.keys()].filter((name) => !previousByName.has(name)).sort();
  const removed = [...previousByName.keys()].filter((name) => !nextByName.has(name)).sort();
  const renameCandidates = removed.flatMap((oldName) => {
    const previous = previousByName.get(oldName);
    const matches = added.filter((newName) => {
      const next = nextByName.get(newName);
      return previous.description === next.description && previous.invocation === next.invocation;
    });
    return matches.length === 1 ? [`${oldName} -> ${matches[0]}`] : [];
  });
  const changed = [];
  for (const [name, next] of nextByName) {
    const previous = previousByName.get(name);
    if (!previous) continue;
    const fields = [];
    if (previous.invocation !== next.invocation) fields.push(`invocation ${previous.invocation} -> ${next.invocation}`);
    if (previous.description !== next.description) fields.push("description");
    if (previous.upstreamHash !== next.upstreamHash) fields.push("content/hash");
    const previousSignals = previous.compatibilitySignals;
    const nextSignals = next.compatibilitySignals;
    if (previousSignals && nextSignals) fields.push(...signalChangeLabels(previousSignals, nextSignals));
    else if (stableJson(previousSignals ?? {}) !== stableJson(nextSignals ?? {})) fields.push("compatibility signals");
    fields.push(...fileChangeLabels(previous, next));
    if (JSON.stringify(previous.adapterIds) !== JSON.stringify(next.adapterIds)) fields.push("adapters");
    if (fields.length > 0) changed.push(`- ${name}: ${fields.join(", ")}`);
  }

  const signalRows = compatibility.skills
    .filter((skill) =>
      skill.signals.callsSkillTool ||
      skill.signals.bareSlashReferences.length > 0 ||
      Object.values(skill.signals.delegation).some(Boolean) ||
      Object.values(skill.signals.sideEffects).some(Boolean),
    )
    .map((skill) => {
      const signals = [];
      if (skill.signals.callsSkillTool) signals.push("Skill tool");
      if (skill.signals.bareSlashReferences.length > 0) signals.push(`slash refs: ${skill.signals.bareSlashReferences.join(", ")}`);
      for (const [key, value] of Object.entries(skill.signals.delegation)) if (value) signals.push(key);
      for (const [key, value] of Object.entries(skill.signals.sideEffects)) if (value) signals.push(key);
      return `- ${skill.name}: ${signals.join("; ")}`;
    });
  const scriptRows = nextLock.skills.flatMap((skill) =>
    skill.upstreamFiles
      .filter((file) =>
        file.mode === "0755" || /(^|\/)(?:scripts?\/|[^/]+\.(?:sh|bash|js|mjs|cjs|ts))$/i.test(file.path),
      )
      .map((file) => `- ${skill.name}: ${file.path} (${file.mode})`),
  );
  const adapterIds = [...new Set(nextLock.skills.flatMap((skill) => skill.adapterIds))].sort();

  return `# Upstream impact report\n\n` +
    `- Repository: ${nextLock.repository}\n` +
    `- Requested ref: ${nextLock.requestedRef}\n` +
    `- Resolved commit: ${nextLock.resolvedCommit}\n` +
    `- Upstream version: ${nextLock.upstreamVersion}\n` +
    `- Previous commit: ${previousLock?.resolvedCommit ?? "none (initial baseline)"}\n\n` +
    `## Provenance\n\n` +
    `- Promoted manifest: ${nextLock.promotedManifestHash}` +
      `${previousLock && previousLock.promotedManifestHash !== nextLock.promotedManifestHash ? " (changed)" : ""}\n` +
    `- Invocation policy: ${nextLock.invocationPolicyHash}` +
      `${previousLock && previousLock.invocationPolicyHash !== nextLock.invocationPolicyHash ? " (changed)" : ""}\n` +
    `- Upstream license: ${nextLock.upstreamLicenseHash}` +
      `${previousLock && previousLock.upstreamLicenseHash !== nextLock.upstreamLicenseHash ? " (changed)" : ""}\n\n` +
    `## Inventory\n\n` +
    `- Added: ${added.length > 0 ? added.join(", ") : "none"}\n` +
    `- Removed: ${removed.length > 0 ? removed.join(", ") : "none"}\n` +
    `- Rename candidates (description/invocation heuristic): ` +
      `${renameCandidates.length > 0 ? renameCandidates.join(", ") : "none"}\n` +
    `- Changed:\n${changed.length > 0 ? changed.join("\n") : "- none"}\n\n` +
    `## Compatibility triage signals\n\n` +
    `${signalRows.length > 0 ? signalRows.join("\n") : "- none"}\n\n` +
    `## Script and executable inventory\n\n` +
    `${scriptRows.length > 0 ? scriptRows.join("\n") : "- none"}\n\n` +
    `## Adapter targets\n\n` +
    `- Applied adapter IDs: ${adapterIds.length > 0 ? adapterIds.join(", ") : "none (Phase 1)"}\n\n` +
    `Text signals are triage evidence only. They are not behavioral compatibility proof.\n`;
}

export async function buildCoreArtifacts({
  sourceRoot,
  outputRoot,
  requestedRef,
  resolvedCommit,
  sourceCommitDate,
  packageVersion,
  previousLock = null,
  enforceAcceptedInventory = true,
}) {
  if (!/^[0-9a-f]{40}$/.test(requestedRef) || resolvedCommit !== requestedRef) {
    throw new Error("Core artifact generation requires one exact resolved commit");
  }
  if (typeof sourceCommitDate !== "string" || Number.isNaN(Date.parse(sourceCommitDate))) {
    throw new Error("Core artifact generation requires a valid source commit date");
  }
  if (typeof packageVersion !== "string" || packageVersion.trim() === "") {
    throw new Error("Core artifact generation requires a harness version");
  }
  const manifestFile = join(sourceRoot, ".claude-plugin", "plugin.json");
  const licenseFile = join(sourceRoot, "LICENSE");
  const manifestBytes = await readFile(manifestFile);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  const upstreamVersion = manifest.version;
  if (typeof upstreamVersion !== "string" || upstreamVersion === "") {
    throw new Error("Upstream plugin manifest is missing version");
  }
  const skills = await inspectPromotedSkills(sourceRoot, manifest);
  const promotedManifestHash = sha256(manifestBytes);
  const policyPath = join(sourceRoot, ".agents", "invocation.md");
  const policyHash = (await pathExists(policyPath)) ? await sha256File(policyPath) : null;
  const licenseHash = await sha256File(licenseFile);
  const counts = {
    promotedCount: skills.length,
    userInvoked: skills.filter((skill) => skill.invocation === "user").length,
    modelInvoked: skills.filter((skill) => skill.invocation === "model").length,
  };
  if (
    enforceAcceptedInventory &&
    (counts.promotedCount !== EXPECTED_PROMOTED_COUNT ||
      counts.userInvoked !== EXPECTED_USER_COUNT ||
      counts.modelInvoked !== EXPECTED_MODEL_COUNT)
  ) {
    throw new Error(
      `Pinned baseline expected ${EXPECTED_PROMOTED_COUNT} skills (${EXPECTED_USER_COUNT} user/${EXPECTED_MODEL_COUNT} model), got ${counts.promotedCount} (${counts.userInvoked}/${counts.modelInvoked})`,
    );
  }

  const upstreamMetadata = {
    schemaVersion: 1,
    repository: UPSTREAM_REPOSITORY,
    requestedRef,
    resolvedCommit,
    sourceCommitDate,
    upstreamVersion,
    promotedManifestHash,
    promotedCount: counts.promotedCount,
  };
  await copyPromotedSource(sourceRoot, join(outputRoot, "vendor", "mattpocock-skills"), skills, upstreamMetadata);

  const coreMetadata = {
    repository: UPSTREAM_REPOSITORY,
    requestedRef,
    resolvedCommit,
    upstreamVersion,
    promotedManifestHash,
  };
  const generated = await generateFromVendor({ packageRoot: outputRoot, outputRoot, coreMetadata });
  const promotedFileCount = skills.reduce((total, skill) => total + skill.upstreamFiles.length, 0);
  const promotedBytes = skills.reduce(
    (total, skill) => total + skill.upstreamFiles.reduce((sum, file) => sum + file.bytes, 0),
    0,
  );
  const lock = {
    schemaVersion: CORE_SCHEMA_VERSION,
    repository: UPSTREAM_REPOSITORY,
    requestedRef,
    resolvedCommit,
    sourceCommitDate,
    upstreamVersion,
    piBaseline: PI_BASELINE,
    promotedManifestPath: ".claude-plugin/plugin.json",
    promotedManifestHash,
    invocationPolicyPath: ".agents/invocation.md",
    invocationPolicyHash: policyHash,
    upstreamLicensePath: "LICENSE",
    upstreamLicenseHash: licenseHash,
    generation: {
      tool: "pi-matt-harness",
      version: packageVersion,
      formatVersion: 1,
      adapters: [],
    },
    inventory: {
      ...counts,
      promotedFileCount,
      promotedBytes,
    },
    skills: generated.generatedSkills.map((skill) => ({
      manifestIndex: skill.manifestIndex,
      name: skill.name,
      description: skill.description,
      invocation: skill.invocation,
      ...(skill.argumentHint ? { argumentHint: skill.argumentHint } : {}),
      directoryName: skill.directoryName,
      directoryNameMatches: skill.directoryNameMatches,
      upstreamPath: skill.upstreamPath,
      generatedPath: skill.generatedPath,
      sidecarPath: skill.sidecarPath,
      sidecarPolicy: skill.sidecarPolicy,
      upstreamHash: skill.upstreamHash,
      generatedHash: skill.generatedHash,
      adapterIds: skill.adapterIds,
      compatibilitySignals: skill.signals,
      upstreamFiles: skill.upstreamFiles,
      generatedFiles: skill.generatedFiles,
    })),
  };
  await writeJson(join(outputRoot, "matt-core.lock.json"), lock);
  await mkdir(join(outputRoot, "licenses"), { recursive: true });
  await writeFile(
    join(outputRoot, "licenses", "mattpocock-skills-LICENSE"),
    await readFile(join(sourceRoot, "LICENSE")),
  );
  await mkdir(join(outputRoot, "reports"), { recursive: true });
  await writeFile(
    join(outputRoot, "reports", "upstream-impact.md"),
    buildImpactReport(previousLock, lock, generated.compatibility),
    "utf8",
  );
  return { lock, ...generated };
}

function countOccurrences(content, marker) {
  return content.split(marker).length - 1;
}

function expectedVendorPaths(lock) {
  return [
    ".agents/invocation.md",
    ".claude-plugin/plugin.json",
    "LICENSE",
    "UPSTREAM.json",
    ...lock.skills.flatMap((skill) =>
      skill.upstreamFiles.map((file) => `${skill.upstreamPath}/${file.path}`),
    ),
  ].sort((a, b) => a.localeCompare(b));
}

function expectedUpstreamMetadata(lock) {
  return {
    schemaVersion: 1,
    repository: lock.repository,
    requestedRef: lock.requestedRef,
    resolvedCommit: lock.resolvedCommit,
    sourceCommitDate: lock.sourceCommitDate,
    upstreamVersion: lock.upstreamVersion,
    promotedManifestHash: lock.promotedManifestHash,
    promotedCount: lock.inventory.promotedCount,
  };
}

export async function validateVendorSnapshot(packageRoot) {
  const lock = await readJson(join(packageRoot, "matt-core.lock.json"));
  if (lock.schemaVersion !== CORE_SCHEMA_VERSION) throw new Error("Unsupported matt-core lock schema");
  const vendorRoot = join(packageRoot, "vendor", "mattpocock-skills");
  const vendorSnapshot = await snapshotTree(vendorRoot);
  if (stableJson(vendorSnapshot.files.map((file) => file.path)) !== stableJson(expectedVendorPaths(lock))) {
    throw new Error("Vendor snapshot contains missing or non-promoted files");
  }
  if ((await sha256File(join(vendorRoot, lock.promotedManifestPath))) !== lock.promotedManifestHash) {
    throw new Error("Vendor manifest hash drift");
  }
  if ((await sha256File(join(vendorRoot, lock.invocationPolicyPath))) !== lock.invocationPolicyHash) {
    throw new Error("Invocation policy hash drift");
  }
  if ((await sha256File(join(vendorRoot, lock.upstreamLicensePath))) !== lock.upstreamLicenseHash) {
    throw new Error("Upstream license hash drift");
  }

  const manifest = await readJson(join(vendorRoot, lock.promotedManifestPath));
  const inspected = await inspectPromotedSkills(vendorRoot, manifest);
  const byName = new Map(inspected.map((skill) => [skill.name, skill]));
  if (byName.size !== lock.skills.length) throw new Error("Vendor promoted inventory count drift");
  for (const lockedSkill of lock.skills) {
    const actual = byName.get(lockedSkill.name);
    if (!actual) throw new Error(`Vendor is missing locked skill: ${lockedSkill.name}`);
    if (
      actual.upstreamPath !== lockedSkill.upstreamPath ||
      actual.description !== lockedSkill.description ||
      actual.invocation !== lockedSkill.invocation ||
      actual.upstreamHash !== lockedSkill.upstreamHash ||
      stableJson(actual.upstreamFiles) !== stableJson(lockedSkill.upstreamFiles) ||
      stableJson(actual.signals) !== stableJson(lockedSkill.compatibilitySignals)
    ) {
      throw new Error(`Vendor metadata/hash drift: ${lockedSkill.name}`);
    }
  }

  const upstreamMetadata = await readJson(join(vendorRoot, "UPSTREAM.json"));
  if (stableJson(upstreamMetadata) !== stableJson(expectedUpstreamMetadata(lock))) {
    throw new Error("vendor/UPSTREAM.json drift");
  }
  return lock;
}

export async function validateCoreArtifacts(packageRoot, { verifyRegeneration = true } = {}) {
  const lock = await readJson(join(packageRoot, "matt-core.lock.json"));
  if (lock.schemaVersion !== CORE_SCHEMA_VERSION) throw new Error("Unsupported matt-core lock schema");
  if (lock.repository !== UPSTREAM_REPOSITORY) throw new Error("Unexpected Matt repository in lock");
  if (lock.requestedRef !== UPSTREAM_REF || lock.resolvedCommit !== UPSTREAM_REF) {
    throw new Error("Phase 1 lock is not pinned to the accepted Matt baseline");
  }
  const packageJson = await readJson(join(packageRoot, "package.json"));
  if (lock.piBaseline !== PI_BASELINE) throw new Error("Core lock Pi baseline drift");
  if (
    lock.generation?.tool !== "pi-matt-harness" ||
    lock.generation?.version !== packageJson.version ||
    lock.generation?.formatVersion !== 1 ||
    lock.generation?.adapters?.length !== 0
  ) {
    throw new Error("Phase 1 generation provenance drift");
  }
  await validateVendorSnapshot(packageRoot);
  const vendorRoot = join(packageRoot, "vendor", "mattpocock-skills");
  const generatedRoot = join(packageRoot, "generated");
  const manifestHash = await sha256File(join(vendorRoot, lock.promotedManifestPath));
  if (manifestHash !== lock.promotedManifestHash) throw new Error("Vendor manifest hash drift");
  const policyHash = await sha256File(join(vendorRoot, lock.invocationPolicyPath));
  if (policyHash !== lock.invocationPolicyHash) throw new Error("Invocation policy hash drift");
  const licenseHash = await sha256File(join(vendorRoot, lock.upstreamLicensePath));
  if (licenseHash !== lock.upstreamLicenseHash) throw new Error("Upstream license hash drift");
  if ((await sha256File(join(packageRoot, "licenses", "mattpocock-skills-LICENSE"))) !== lock.upstreamLicenseHash) {
    throw new Error("Packaged upstream license does not match vendor license");
  }

  const names = new Set();
  let userCount = 0;
  let modelCount = 0;
  for (const skill of lock.skills) {
    if (names.has(skill.name)) throw new Error(`Duplicate lock skill: ${skill.name}`);
    names.add(skill.name);
    if (skill.invocation === "user") userCount += 1;
    else if (skill.invocation === "model") modelCount += 1;
    else throw new Error(`Invalid invocation in lock: ${skill.name}`);

    const vendorSkillRoot = join(vendorRoot, skill.upstreamPath);
    const generatedSkillRoot = join(packageRoot, dirname(skill.generatedPath));
    const [vendorSnapshot, generatedSnapshot] = await Promise.all([
      snapshotTree(vendorSkillRoot),
      snapshotTree(generatedSkillRoot),
    ]);
    if (vendorSnapshot.hash !== skill.upstreamHash) throw new Error(`Vendor hash drift: ${skill.name}`);
    if (generatedSnapshot.hash !== skill.generatedHash) throw new Error(`Generated hash drift: ${skill.name}`);
    if (stableJson(vendorSnapshot.files) !== stableJson(skill.upstreamFiles)) {
      throw new Error(`Vendor file inventory drift: ${skill.name}`);
    }
    if (stableJson(generatedSnapshot.files) !== stableJson(skill.generatedFiles)) {
      throw new Error(`Generated file inventory drift: ${skill.name}`);
    }
    const generatedSkillDocument = await readFile(join(generatedSkillRoot, "SKILL.md"), "utf8");
    const parsed = parseSkillDocument(generatedSkillDocument, skill.generatedPath);
    if (parsed.name !== skill.name || parsed.invocation !== skill.invocation || parsed.description !== skill.description) {
      throw new Error(`Generated frontmatter drift: ${skill.name}`);
    }
    if (countOccurrences(generatedSkillDocument, ADAPTER_START) !== countOccurrences(generatedSkillDocument, ADAPTER_END)) {
      throw new Error(`Unbalanced adapter markers: ${skill.name}`);
    }
    if (countOccurrences(generatedSkillDocument, ADAPTER_START) > 1) {
      throw new Error(`Duplicate adapter markers: ${skill.name}`);
    }
    await parseSidecar(join(generatedSkillRoot, "agents", "openai.yaml"), skill.invocation);
    await validateRelativeReferences(generatedSkillRoot);
  }

  if (
    lock.skills.length !== lock.inventory.promotedCount ||
    userCount !== lock.inventory.userInvoked ||
    modelCount !== lock.inventory.modelInvoked
  ) {
    throw new Error("Core lock counts do not match skill inventory");
  }
  if (
    lock.inventory.promotedCount !== EXPECTED_PROMOTED_COUNT ||
    lock.inventory.userInvoked !== EXPECTED_USER_COUNT ||
    lock.inventory.modelInvoked !== EXPECTED_MODEL_COUNT
  ) {
    throw new Error("Core lock does not match accepted 25/14/11 baseline");
  }

  const catalog = await readJson(join(generatedRoot, "catalog.json"));
  if (catalog.schemaVersion !== CATALOG_SCHEMA_VERSION) throw new Error("Unsupported catalog schema");
  if (catalog.source.resolvedCommit !== lock.resolvedCommit) throw new Error("Catalog provenance drift");
  if (stableJson(catalog.skills) !== stableJson(lock.skills.map(catalogEntry))) {
    throw new Error("Generated catalog does not match core lock");
  }
  const compatibility = await readJson(join(generatedRoot, "compatibility.json"));
  if (compatibility.sourceCommit !== lock.resolvedCommit || compatibility.adaptersApplied.length !== 0) {
    throw new Error("Phase 1 compatibility metadata drift");
  }

  const generatedEntries = (await import("node:fs/promises")).readdir(join(generatedRoot, "skills"), { withFileTypes: true });
  const generatedDirectories = (await generatedEntries)
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  if (stableJson(generatedDirectories) !== stableJson([...names].sort())) {
    throw new Error("generated/skills contains non-promoted or missing directories");
  }

  if (verifyRegeneration) {
    const temporaryRoot = join(packageRoot, `.pi-matt-generate-check-${process.pid}`);
    await rm(temporaryRoot, { recursive: true, force: true });
    await mkdir(temporaryRoot, { recursive: true });
    try {
      await generateFromVendor({
        packageRoot,
        outputRoot: temporaryRoot,
        coreMetadata: {
          repository: lock.repository,
          requestedRef: lock.requestedRef,
          resolvedCommit: lock.resolvedCommit,
          upstreamVersion: lock.upstreamVersion,
          promotedManifestHash: lock.promotedManifestHash,
        },
      });
      const differences = await compareTrees(join(packageRoot, "generated"), join(temporaryRoot, "generated"));
      if (differences.length > 0) {
        throw new Error(`Generated output is not byte-identical:\n- ${differences.join("\n- ")}`);
      }
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  }

  const upstreamMetadata = await readJson(join(vendorRoot, "UPSTREAM.json"));
  if (
    upstreamMetadata.resolvedCommit !== lock.resolvedCommit ||
    upstreamMetadata.promotedManifestHash !== lock.promotedManifestHash ||
    upstreamMetadata.promotedCount !== lock.inventory.promotedCount
  ) {
    throw new Error("vendor/UPSTREAM.json drift");
  }
  return lock;
}

export async function readPackageVersion(packageRoot) {
  const packageJson = await readJson(join(packageRoot, "package.json"));
  return packageJson.version;
}

export function repoRelative(packageRoot, path) {
  return toPosix(relative(packageRoot, path));
}
