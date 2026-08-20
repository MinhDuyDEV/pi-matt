import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("compiled extension registers only /matt-version", async () => {
  const module = await import(`${pathToFileURL(join(packageRoot, "dist", "extensions", "index.js")).href}?t=${Date.now()}`);
  const commands = new Map();
  const sentMessages = [];
  module.default({
    registerCommand(name, definition) {
      commands.set(name, definition);
    },
    sendMessage(message, options) {
      sentMessages.push({ message, options });
    },
  });
  assert.deepEqual([...commands.keys()], ["matt-version"]);
  const messages = [];
  await commands.get("matt-version").handler("", {
    hasUI: true,
    ui: { notify(message, level) { messages.push({ message, level }); } },
  });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].level, "info");
  assert.match(messages[0].message, /pi-matt-harness 0\.1\.0/);
  assert.match(messages[0].message, /Matt core 1\.2\.3 @ 885e2ca4d842/);
  assert.match(messages[0].message, /Pi baseline 0\.84\.2/);
  assert.match(messages[0].message, /Promoted skills: 25 \(14 user, 11 model\)/);
  await commands.get("matt-version").handler("", { hasUI: false, ui: {} });
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].message.customType, "pi-matt-version");
  assert.match(sentMessages[0].message.content, /Capabilities lock: schema 1; profile minimal/);
  assert.deepEqual(sentMessages[0].options, { triggerTurn: false });
});

test("compiled extension embeds no Phase 2 command or runtime", async () => {
  const source = await readFile(join(packageRoot, "dist", "extensions", "index.js"), "utf8");
  for (const forbidden of [
    "registerTool(",
    'registerCommand("clear"',
    'registerCommand("doctor"',
    'registerCommand("task"',
    'registerCommand("skill"',
  ]) {
    assert.equal(source.includes(forbidden), false, `compiled extension unexpectedly contains ${forbidden}`);
  }
});
