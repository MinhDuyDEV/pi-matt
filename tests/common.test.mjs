import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { assertContained, normalizeRelativePath } from "../scripts/lib/common.mjs";

test("managed path containment accepts root/children and rejects siblings", () => {
  const root = resolve("fixture-root");
  assert.equal(assertContained(root, root), root);
  assert.equal(assertContained(root, resolve(root, "child", "file.md")), resolve(root, "child", "file.md"));
  assert.throws(() => assertContained(root, resolve(root, "..", "sibling")), /escapes/);
});

test("normalized relative paths reject traversal and ambiguity", () => {
  assert.equal(normalizeRelativePath("./skills/example"), "skills/example");
  for (const invalid of ["", "../escape", "skills/../escape", "/absolute", "skills//example"]) {
    assert.throws(() => normalizeRelativePath(invalid));
  }
});
