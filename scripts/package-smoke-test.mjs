import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readJson } from "./lib/common.mjs";
import { run } from "./lib/process.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const smokeRoot = await mkdtemp(join(tmpdir(), "pi-matt-package-smoke-"));
const packRoot = join(smokeRoot, "pack");
const installRoot = join(smokeRoot, "npm-install");
const homeRoot = join(smokeRoot, "home");
const workRoot = join(smokeRoot, "work");
const agentDir = join(homeRoot, ".pi", "agent");
const piBinary = join(packageRoot, "node_modules", ".bin", process.platform === "win32" ? "pi.cmd" : "pi");
const expectedPiVersion = process.env.PI_MATT_EXPECTED_PI_VERSION ?? "0.84.2";

function posix(path) {
  return path.split(sep).join("/");
}

function cleanEnvironment() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined || key.startsWith("PI_")) continue;
    env[key] = value;
  }
  return {
    ...env,
    HOME: homeRoot,
    USERPROFILE: homeRoot,
    XDG_CONFIG_HOME: join(homeRoot, ".config"),
    PI_CODING_AGENT_DIR: agentDir,
    PI_OFFLINE: "1",
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    CI: "1",
  };
}

function parseJsonLines(stdout) {
  return stdout.split(/\r?\n/).filter(Boolean).map((line) => {
    try {
      return JSON.parse(line);
    } catch (error) {
      throw new Error(`Pi RPC emitted a non-JSON line: ${line}\n${error.message}`);
    }
  });
}

try {
  await Promise.all([
    mkdir(packRoot, { recursive: true }),
    mkdir(installRoot, { recursive: true }),
    mkdir(homeRoot, { recursive: true }),
    mkdir(workRoot, { recursive: true }),
  ]);

  const piVersion = (await run(piBinary, ["--version"], { env: cleanEnvironment() })).stdout.trim();
  assert.equal(piVersion, expectedPiVersion, "package smoke did not run against the requested Pi version");

  const packOutput = await run(
    "npm",
    ["pack", "--json", "--ignore-scripts", "--pack-destination", packRoot],
    { cwd: packageRoot, timeoutMs: 180_000 },
  );
  const packed = JSON.parse(packOutput.stdout)[0];
  assert.ok(packed?.filename, "npm pack did not return a tarball filename");
  const tarball = join(packRoot, packed.filename);
  const packedPaths = (packed.files ?? []).map((file) => posix(file.path)).sort();
  const packedPathSet = new Set(packedPaths);

  for (const required of [
    "package.json",
    "dist/extensions/index.js",
    "generated/catalog.json",
    "generated/compatibility.json",
    "matt-core.lock.json",
    "capabilities.lock.json",
    "schemas/matt-core-lock.schema.json",
    "schemas/capabilities-lock.schema.json",
    "licenses/mattpocock-skills-LICENSE",
    "LICENSE",
    "NOTICE",
    "README.md",
  ]) {
    assert.ok(packedPathSet.has(required), `tarball is missing ${required}`);
  }
  for (const path of packedPaths) {
    assert.ok(
      path === "package.json" ||
        ["LICENSE", "NOTICE", "README.md", "matt-core.lock.json", "capabilities.lock.json"].includes(path) ||
        ["dist/", "generated/", "schemas/", "licenses/"].some((prefix) => path.startsWith(prefix)),
      `tarball contains a non-runtime path: ${path}`,
    );
  }
  for (const forbiddenPrefix of ["vendor/", "scripts/", "src/", "tests/", "reports/", "docs/", "node_modules/"]) {
    assert.equal(
      packedPaths.some((path) => path.startsWith(forbiddenPrefix)),
      false,
      `tarball must exclude ${forbiddenPrefix}`,
    );
  }

  const catalog = await readJson(join(packageRoot, "generated", "catalog.json"));
  for (const skill of catalog.skills) {
    assert.ok(packedPathSet.has(`generated/skills/${skill.name}/SKILL.md`), `tarball is missing skill ${skill.name}`);
  }

  const env = cleanEnvironment();
  await writeFile(join(installRoot, "package.json"), '{"name":"pi-matt-smoke-root","private":true}\n');
  await run(
    "npm",
    ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--no-save", "--no-package-lock", tarball],
    { cwd: installRoot, env, timeoutMs: 180_000 },
  );
  const installedPackage = join(installRoot, "node_modules", "pi-matt-harness");
  const installedMetadata = await readJson(join(installedPackage, "package.json"));
  const installedCoreLock = await readJson(join(installedPackage, "matt-core.lock.json"));
  const installedCapabilitiesLock = await readJson(join(installedPackage, "capabilities.lock.json"));
  assert.equal(installedMetadata.name, "pi-matt-harness");
  assert.equal(installedMetadata.version, "0.1.0");
  assert.equal(installedMetadata.engines?.node, ">=22.19.0");
  for (const lifecycle of ["preinstall", "install", "postinstall"]) {
    assert.equal(installedMetadata.scripts?.[lifecycle], undefined);
  }
  for (const dependencyGroup of ["dependencies", "optionalDependencies", "bundledDependencies"]) {
    const value = installedMetadata[dependencyGroup];
    assert.equal(Array.isArray(value) ? value.length : Object.keys(value ?? {}).length, 0);
  }
  assert.equal(installedCoreLock.resolvedCommit, "885e2ca4d842d139e9aef4e48d366c63cb1b8013");
  assert.equal(installedCoreLock.skills.length, 25);
  assert.equal(installedCapabilitiesLock.optionalPackagesEnabledByDefault, false);
  assert.equal(installedCapabilitiesLock.packages.every((entry) => entry.phase1State === "disabled"), true);

  const install = await run(piBinary, ["install", installedPackage], {
    cwd: workRoot,
    env,
    timeoutMs: 120_000,
  });
  assert.match(install.stdout, /Installed /);

  const settings = await readJson(join(agentDir, "settings.json"));
  assert.equal(settings.packages?.length, 1, "clean-home smoke must install exactly one package");
  const configuredSource = typeof settings.packages[0] === "string"
    ? settings.packages[0]
    : settings.packages[0].source;
  const resolvedConfiguredSource = resolve(agentDir, configuredSource);
  assert.equal(posix(resolvedConfiguredSource), posix(installedPackage));

  const rpcInput = [
    JSON.stringify({ id: "commands", type: "get_commands" }),
    JSON.stringify({ id: "version", type: "prompt", message: "/matt-version" }),
    "",
  ].join("\n");
  const rpc = await run(piBinary, ["--mode", "rpc", "--no-session"], {
    cwd: workRoot,
    env,
    input: rpcInput,
    timeoutMs: 120_000,
  });
  assert.equal(rpc.stderr.trim(), "", `Pi RPC stderr was not empty: ${rpc.stderr}`);
  const messages = parseJsonLines(rpc.stdout);
  assert.equal(messages.some((message) => message.type === "extension_error"), false, "extension load error");

  const commandResponse = messages.find((message) => message.id === "commands");
  assert.equal(commandResponse?.success, true, "get_commands failed");
  const commands = commandResponse.data.commands;
  const packageCommands = commands.filter((command) => {
    const baseDir = command.sourceInfo?.baseDir;
    return typeof baseDir === "string" && posix(resolve(baseDir)) === posix(installedPackage);
  });
  const extensionCommands = packageCommands.filter((command) => command.source === "extension");
  const skillCommands = packageCommands.filter((command) => command.source === "skill");
  assert.deepEqual(extensionCommands.map((command) => command.name), ["matt-version"]);
  assert.deepEqual(
    skillCommands.map((command) => command.name).sort(),
    catalog.skills.map((skill) => `skill:${skill.name}`).sort(),
  );
  assert.equal(packageCommands.length, 26, "package must expose one extension command and 25 skills");
  for (const command of packageCommands) {
    const path = command.sourceInfo?.path;
    assert.ok(typeof path === "string" && posix(resolve(path)).startsWith(`${posix(installedPackage)}/`));
    assert.equal(path.includes(`${sep}vendor${sep}`), false, "Pi loaded a vendored source path");
  }

  const versionResponse = messages.find((message) => message.id === "version");
  assert.equal(versionResponse?.success, true, "/matt-version command failed");
  const notification = messages.find(
    (message) => message.type === "extension_ui_request" && message.method === "notify",
  );
  assert.equal(notification?.notifyType, "info");
  assert.match(notification?.message ?? "", /pi-matt-harness 0\.1\.0/);
  assert.match(notification?.message ?? "", /Pi baseline 0\.84\.2/);
  assert.match(notification?.message ?? "", /Matt core 1\.2\.3 @ 885e2ca4d842/);
  assert.match(notification?.message ?? "", /Promoted skills: 25 \(14 user, 11 model\)/);
  assert.match(notification?.message ?? "", /Adapters: none \(Phase 1\)/);

  console.log(
    `Package smoke passed: ${packedPaths.length} tarball files, Pi ${piVersion}, ` +
      `${skillCommands.length} skills, /matt-version.`,
  );
} finally {
  await rm(smokeRoot, { recursive: true, force: true });
}
