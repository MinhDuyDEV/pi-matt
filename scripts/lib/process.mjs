import { spawn } from "node:child_process";
import { mkdir, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathExists } from "./common.mjs";

export async function run(command, args, options = {}) {
  const {
    cwd,
    env = process.env,
    timeoutMs = 120_000,
    allowFailure = false,
    input,
  } = options;

  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      shell: false,
      stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 2_000).unref();
    }, timeoutMs);
    timer.unref();

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const result = { code: code ?? 1, signal, stdout, stderr, timedOut };
      if (!allowFailure && (timedOut || code !== 0)) {
        const detail = [
          `${command} ${args.join(" ")} failed${timedOut ? " (timeout)" : ` with exit ${code}`}`,
          stderr.trim(),
          stdout.trim(),
        ].filter(Boolean).join("\n");
        reject(new Error(detail));
        return;
      }
      resolvePromise(result);
    });
    if (input !== undefined) {
      child.stdin.end(input);
    }
  });
}

export async function checkoutExactRef({ repository, ref, destination }) {
  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });
  await run("git", ["init", "--quiet"], { cwd: destination });
  await run("git", ["remote", "add", "origin", repository], { cwd: destination });
  await run("git", ["fetch", "--quiet", "--depth=1", "origin", ref], {
    cwd: destination,
    timeoutMs: 180_000,
  });
  await run("git", ["checkout", "--quiet", "--detach", "FETCH_HEAD"], { cwd: destination });
  const commit = (await run("git", ["rev-parse", "HEAD"], { cwd: destination })).stdout.trim();
  const sourceCommitDate = (
    await run("git", ["show", "-s", "--format=%cI", "HEAD"], { cwd: destination })
  ).stdout.trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`Git returned an invalid commit: ${commit}`);
  return { commit, sourceCommitDate };
}

export async function replaceManagedPaths({ packageRoot, stageRoot, paths }) {
  const backupRoot = join(packageRoot, `.pi-matt-backup-${process.pid}-${Date.now()}`);
  await mkdir(backupRoot, { recursive: true });
  const backedUp = [];
  const installed = [];

  try {
    for (const relativePath of paths) {
      const staged = resolve(stageRoot, relativePath);
      const destination = resolve(packageRoot, relativePath);
      if (!(await pathExists(staged))) throw new Error(`Staged artifact is missing: ${relativePath}`);
      await mkdir(dirname(destination), { recursive: true });
      if (await pathExists(destination)) {
        const backup = resolve(backupRoot, relativePath);
        await mkdir(dirname(backup), { recursive: true });
        await rename(destination, backup);
        backedUp.push({ destination, backup });
      }
      await rename(staged, destination);
      installed.push(destination);
    }
  } catch (error) {
    for (const destination of installed.reverse()) {
      await rm(destination, { recursive: true, force: true });
    }
    for (const { destination, backup } of backedUp.reverse()) {
      if (await pathExists(backup)) {
        await mkdir(dirname(destination), { recursive: true });
        await rename(backup, destination);
      }
    }
    throw error;
  } finally {
    await rm(backupRoot, { recursive: true, force: true });
  }
}
