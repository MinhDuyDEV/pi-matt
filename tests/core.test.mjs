import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  generateFromVendor,
  parseSkillDocument,
  validateCoreArtifacts,
  validateRelativeReferences,
  validateVendorSnapshot,
} from "../scripts/lib/core.mjs";
import { readJson } from "../scripts/lib/common.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("frontmatter parser accepts valid skill metadata", () => {
  const parsed = parseSkillDocument(
    "---\nname: example-skill\ndescription: Example.\ndisable-model-invocation: true\n---\n\nBody\n",
    "fixture/SKILL.md",
  );
  assert.equal(parsed.frontmatter.name, "example-skill");
  assert.equal(parsed.frontmatter["disable-model-invocation"], true);
  assert.equal(parsed.body.trim(), "Body");
});

test("frontmatter parser rejects malformed or unknown metadata", () => {
  assert.throws(
    () => parseSkillDocument("name: no-fence\n", "fixture/SKILL.md"),
    /Missing YAML frontmatter/,
  );
  assert.throws(
    () => parseSkillDocument("---\nname: example\ndescription: x\nunknown: true\n---\n", "fixture/SKILL.md"),
    /unknown frontmatter key/i,
  );
  assert.throws(
    () => parseSkillDocument("---\nname: example\ndescription: x\ndisable-model-invocation: yes\n---\n", "fixture/SKILL.md"),
    /must be boolean/,
  );
});

test("relative-reference validation checks managed paths in fenced command examples", async () => {
  const temp = await mkdtemp(join(tmpdir(), "pi-matt-reference-test-"));
  try {
    await writeFile(
      join(temp, "SKILL.md"),
      "---\nname: fixture\ndescription: Fixture.\n---\n\n```bash\nbash scripts/missing.sh\n```\n",
    );
    await assert.rejects(() => validateRelativeReferences(temp), /scripts\/missing\.sh/);
    await mkdir(join(temp, "scripts"), { recursive: true });
    await writeFile(join(temp, "scripts", "missing.sh"), "#!/bin/sh\n");
    await validateRelativeReferences(temp);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("committed vendor, generated output, and lock are internally consistent", async () => {
  const vendorLock = await validateVendorSnapshot(packageRoot);
  const fullLock = await validateCoreArtifacts(packageRoot);
  assert.equal(vendorLock.resolvedCommit, "885e2ca4d842d139e9aef4e48d366c63cb1b8013");
  assert.equal(fullLock.inventory.promotedCount, 25);
  assert.equal(fullLock.inventory.userInvoked, 14);
  assert.equal(fullLock.inventory.modelInvoked, 11);
});

test("generation from vendor is byte-identical", async () => {
  const temp = await mkdtemp(join(tmpdir(), "pi-matt-generate-test-"));
  try {
    const lock = await readJson(join(packageRoot, "matt-core.lock.json"));
    await generateFromVendor({
      packageRoot,
      outputRoot: temp,
      coreMetadata: {
        schemaVersion: lock.schemaVersion,
        repository: lock.repository,
        requestedRef: lock.requestedRef,
        resolvedCommit: lock.resolvedCommit,
        upstreamVersion: lock.upstreamVersion,
        promotedManifestHash: lock.promotedManifestHash,
        generation: lock.generation,
      },
    });
    assert.equal(
      await readFile(join(temp, "generated", "catalog.json"), "utf8"),
      await readFile(join(packageRoot, "generated", "catalog.json"), "utf8"),
    );
    for (const skill of lock.skills) {
      assert.equal(
        await readFile(join(temp, "generated", "skills", skill.name, "SKILL.md"), "utf8"),
        await readFile(join(packageRoot, "generated", "skills", skill.name, "SKILL.md"), "utf8"),
      );
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("vendor validation detects mutation", async () => {
  const temp = await mkdtemp(join(tmpdir(), "pi-matt-vendor-test-"));
  try {
    await mkdir(join(temp, "vendor", "mattpocock-skills"), { recursive: true });
    await writeFile(join(temp, "matt-core.lock.json"), await readFile(join(packageRoot, "matt-core.lock.json")));
    const source = join(packageRoot, "vendor", "mattpocock-skills");
    const destination = join(temp, "vendor", "mattpocock-skills");
    const { cp } = await import("node:fs/promises");
    await cp(source, destination, { recursive: true, force: true });
    const skillPath = join(destination, "skills", "engineering", "ask-matt", "SKILL.md");
    await writeFile(skillPath, `${await readFile(skillPath, "utf8")}\nMutation.\n`);
    await assert.rejects(() => validateVendorSnapshot(temp), /Vendor (?:skill|metadata\/hash) drift/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
