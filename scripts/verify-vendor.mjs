import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateVendorSnapshot } from "./lib/core.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lock = await validateVendorSnapshot(packageRoot);
console.log(
  `Vendor verified: ${lock.resolvedCommit}, ${lock.inventory.promotedCount} skills, ` +
    `${lock.inventory.promotedFileCount} files.`,
);
