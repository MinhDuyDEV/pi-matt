# Upstream sync

Phase 1 pins `mattpocock/skills` to the exact commit recorded in `scripts/upstream.config.mjs` and `matt-core.lock.json`.

## Rules

- Runtime, install, and postinstall never fetch upstream.
- `vendor/mattpocock-skills/` is immutable outside the sync script.
- `.claude-plugin/plugin.json` is the sync-time promoted-list authority.
- Only the 25 promoted directories are copied; misc, in-progress, deprecated, and other buckets are excluded.
- Generated skills are deterministic copies of the vendor snapshot in Phase 1. No Pi adapter blocks are applied yet.
- Every sync stages and validates all artifacts before replacing managed working files.

## Commands

```bash
npm ci --ignore-scripts
npm run diff:upstream -- --ref <exact-commit>
npm run sync:upstream -- --ref <exact-commit>
npm run generate
npm run validate:schemas
npm run validate:static
npm run smoke:package
```

`diff:upstream` emits a human-readable provenance, inventory/rename, invocation/description, cross-skill/delegation/side-effect, script/executable, adapter, and license-impact report without mutating managed artifacts. Text signals are triage evidence only, not behavioral proof.

`sync:upstream` fetches the requested ref into a temporary checkout, verifies the resolved commit, parses all frontmatter with a YAML parser, cross-checks OpenAI sidecar invocation policy, validates references, stages vendor/generated/lock/license/report artifacts, validates byte identity, and then swaps the managed paths.

## Review checklist

1. Review `reports/upstream-impact.md`.
2. Review `matt-core.lock.json`, especially invocation changes and hashes.
3. Confirm the promoted count and 14-user/11-model split for the accepted initial baseline.
4. Run `npm run check` on Node 22 and Node 24.
5. Do not call static metadata checks behavioral compatibility proof.
