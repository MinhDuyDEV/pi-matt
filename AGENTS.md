# Pi-Matt contributor notes

- `vendor/mattpocock-skills/` is an immutable exact upstream snapshot. Only `npm run sync:upstream` may replace it.
- `generated/`, `matt-core.lock.json`, `licenses/mattpocock-skills-LICENSE`, and `reports/upstream-impact.md` are generated artifacts. Do not edit them by hand.
- Run `npm run generate` after changing deterministic adapter/generation code.
- `npm run refresh:capabilities` is networked and may only be used for an intentional provenance re-audit; review every lock diff.
- Run `npm run check` before release work. CI runs it on Node 22 and Node 24.
- Phase 1 intentionally exposes only `/matt-version`; the `skill` bridge, aliases, `/clear`, adapters, task runtime, capability activation, doctor, and safety runtime belong to later phases.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues at `MinhDuyDEV/pi-matt`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five canonical triage state labels, plus `bug` and `enhancement`. See `docs/agents/triage-labels.md`.

### Domain docs

This repository uses a single-context domain documentation layout. See `docs/agents/domain.md`.
