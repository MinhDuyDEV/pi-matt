import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

interface CoreLock {
  resolvedCommit: string;
  upstreamVersion: string;
  piBaseline: string;
  inventory: {
    promotedCount: number;
    userInvoked: number;
    modelInvoked: number;
  };
  skills: Array<{ adapterIds: string[] }>;
}

interface CapabilitiesLock {
  schemaVersion: number;
  defaultProfile: string;
}

interface PackageMetadata {
  name: string;
  version: string;
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function findPackageRoot(modulePath: string): string {
  let current = dirname(modulePath);
  for (let depth = 0; depth < 6; depth += 1) {
    if (
      existsSync(join(current, "package.json")) &&
      existsSync(join(current, "matt-core.lock.json")) &&
      existsSync(join(current, "capabilities.lock.json"))
    ) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new Error(`Unable to locate pi-matt package root from ${modulePath}`);
}

export function formatMattVersion(
  packageMetadata: PackageMetadata,
  core: CoreLock,
  capabilities: CapabilitiesLock,
): string {
  const adapterIds = [...new Set(core.skills.flatMap((skill) => skill.adapterIds))].sort();
  const adapters = adapterIds.length > 0 ? adapterIds.join(", ") : "none (Phase 1)";

  return [
    `${packageMetadata.name} ${packageMetadata.version}`,
    `Pi baseline ${core.piBaseline}`,
    `Matt core ${core.upstreamVersion} @ ${core.resolvedCommit.slice(0, 12)}`,
    `Promoted skills: ${core.inventory.promotedCount} (${core.inventory.userInvoked} user, ${core.inventory.modelInvoked} model)`,
    `Adapters: ${adapters}`,
    `Capabilities lock: schema ${capabilities.schemaVersion}; profile ${capabilities.defaultProfile}`,
  ].join("\n");
}

const packageRoot = findPackageRoot(fileURLToPath(import.meta.url));
const coreLock = readJson<CoreLock>(join(packageRoot, "matt-core.lock.json"));
const capabilitiesLock = readJson<CapabilitiesLock>(join(packageRoot, "capabilities.lock.json"));
const packageMetadata = readJson<PackageMetadata>(join(packageRoot, "package.json"));

export default function piMattPhaseOne(pi: ExtensionAPI): void {
  pi.registerCommand("matt-version", {
    description: "Show pinned Pi-Matt and Matt core provenance",
    handler: async (_args, ctx) => {
      const report = formatMattVersion(packageMetadata, coreLock, capabilitiesLock);
      if (ctx.hasUI) {
        ctx.ui.notify(report, "info");
        return;
      }

      pi.sendMessage(
        {
          customType: "pi-matt-version",
          content: report,
          display: true,
          details: {
            packageRoot: resolve(packageRoot),
            coreCommit: coreLock.resolvedCommit,
            coreLock: join(packageRoot, "matt-core.lock.json"),
            capabilitiesLock: join(packageRoot, "capabilities.lock.json"),
          },
        },
        { triggerTurn: false },
      );
    },
  });
}
