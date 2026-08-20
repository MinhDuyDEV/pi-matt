import { createHash } from "node:crypto";
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

export function stableJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

export async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, stableJson(value), "utf8");
}

export function sha256(value) {
  const data = typeof value === "string" ? Buffer.from(value) : value;
  return `sha256:${createHash("sha256").update(data).digest("hex")}`;
}

export async function sha256File(path) {
  return sha256(await readFile(path));
}

export function toPosix(path) {
  return path.split(sep).join("/");
}

export function normalizeRelativePath(input, label = "path") {
  if (typeof input !== "string" || input.trim() === "") {
    throw new Error(`${label} must be a non-empty string`);
  }
  const normalized = input.replaceAll("\\", "/").replace(/^\.\//, "");
  if (normalized.startsWith("/") || normalized === ".." || normalized.startsWith("../")) {
    throw new Error(`${label} escapes its root: ${input}`);
  }
  const parts = normalized.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    throw new Error(`${label} is not normalized: ${input}`);
  }
  return parts.join("/");
}

export function assertContained(root, candidate, label = "path") {
  const absoluteRoot = resolve(root);
  const absoluteCandidate = resolve(candidate);
  const rel = relative(absoluteRoot, absoluteCandidate);
  if (rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`))) {
    return absoluteCandidate;
  }
  throw new Error(`${label} escapes ${absoluteRoot}: ${absoluteCandidate}`);
}

export async function pathExists(path) {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error && error.code === "ENOENT") return false;
    throw error;
  }
}

function normalizedMode(stats) {
  return stats.mode & 0o111 ? "0755" : "0644";
}

export async function listFiles(root) {
  const files = [];

  async function visit(current, prefix) {
    const entries = await readdir(current, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const absolute = resolve(current, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const stats = await lstat(absolute);
      if (stats.isSymbolicLink()) {
        throw new Error(`Symlinks are not allowed in managed artifacts: ${absolute}`);
      }
      if (stats.isDirectory()) {
        await visit(absolute, rel);
        continue;
      }
      if (!stats.isFile()) {
        throw new Error(`Unsupported file type in managed artifacts: ${absolute}`);
      }
      files.push({
        path: toPosix(rel),
        bytes: stats.size,
        mode: normalizedMode(stats),
        hash: sha256(await readFile(absolute)),
      });
    }
  }

  await visit(root, "");
  return files;
}

export function hashFileInventory(files) {
  const hash = createHash("sha256");
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    hash.update(file.path);
    hash.update("\0");
    hash.update(file.mode);
    hash.update("\0");
    hash.update(String(file.bytes));
    hash.update("\0");
    hash.update(file.hash);
    hash.update("\n");
  }
  return `sha256:${hash.digest("hex")}`;
}

export async function snapshotTree(root) {
  const files = await listFiles(root);
  return {
    hash: hashFileInventory(files),
    fileCount: files.length,
    totalBytes: files.reduce((total, file) => total + file.bytes, 0),
    files,
  };
}

export async function copyTree(source, destination) {
  const sourceStats = await lstat(source);
  if (!sourceStats.isDirectory()) {
    throw new Error(`Expected directory: ${source}`);
  }
  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });

  async function copyDirectory(from, to) {
    const entries = await readdir(from, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const sourcePath = resolve(from, entry.name);
      const destinationPath = resolve(to, entry.name);
      const stats = await lstat(sourcePath);
      if (stats.isSymbolicLink()) {
        throw new Error(`Refusing to copy symlink from upstream: ${sourcePath}`);
      }
      if (stats.isDirectory()) {
        await mkdir(destinationPath, { recursive: true });
        await copyDirectory(sourcePath, destinationPath);
        continue;
      }
      if (!stats.isFile()) {
        throw new Error(`Unsupported upstream file type: ${sourcePath}`);
      }
      await mkdir(dirname(destinationPath), { recursive: true });
      await copyFile(sourcePath, destinationPath);
      await chmod(destinationPath, stats.mode & 0o111 ? 0o755 : 0o644);
    }
  }

  await copyDirectory(source, destination);
}

export async function compareTrees(leftRoot, rightRoot) {
  const [left, right] = await Promise.all([snapshotTree(leftRoot), snapshotTree(rightRoot)]);
  if (left.hash === right.hash) return [];

  const leftFiles = new Map(left.files.map((file) => [file.path, file]));
  const rightFiles = new Map(right.files.map((file) => [file.path, file]));
  const allPaths = [...new Set([...leftFiles.keys(), ...rightFiles.keys()])].sort();
  const differences = [];
  for (const path of allPaths) {
    const a = leftFiles.get(path);
    const b = rightFiles.get(path);
    if (!a) differences.push(`missing on left: ${path}`);
    else if (!b) differences.push(`missing on right: ${path}`);
    else if (a.hash !== b.hash || a.mode !== b.mode || a.bytes !== b.bytes) {
      differences.push(`content/mode differs: ${path}`);
    }
  }
  return differences;
}
