# pi-matt-harness

Unofficial community Pi adapter for [`mattpocock/skills`](https://github.com/mattpocock/skills). Not affiliated with or endorsed by Matt Pocock unless explicitly stated.

## Status

**Phase 1 — reproducible core.** This package currently provides:

- an exact Matt upstream lock at commit `885e2ca4d842d139e9aef4e48d366c63cb1b8013`;
- an immutable promoted vendor snapshot;
- 25 deterministic Pi-loadable generated skills;
- static inventory, frontmatter, invocation, link, license, and hash validation;
- exact optional-capability provenance without enabling optional packages;
- a clean-home Pi `0.84.2` tarball smoke harness;
- `/matt-version`.

Phase 1 does **not** yet claim runtime workflow compatibility. The model-callable `skill` bridge, plain aliases, `/clear`, Pi-specific skill adapters, doctor, delegation, and safety runtime are later phases.

## Install

When published:

```bash
pi install npm:pi-matt-harness@0.1.0
```

Local development package:

```bash
npm ci --ignore-scripts
npm run check
pi install /absolute/path/to/pi-matt
```

Do not install the same promoted Matt skills through `skills.sh` into another Pi-scanned location at the same time. Pi keeps the first duplicate skill it finds, which can mix versions.

## Commands

```text
/matt-version  Show harness version, Pi baseline, Matt commit, promoted counts,
               adapter state, and capability-lock schema.
```

Pi also discovers all generated skills through its canonical `/skill:<name>` commands.

## Reproducible core workflow

```bash
npm ci --ignore-scripts
npm run sync:upstream       # explicit networked sync of the exact configured ref
npm run generate            # offline regeneration from the locked vendor snapshot
npm run validate:schemas    # offline JSON Schema validation for both locks
npm run validate:static     # offline catalog/hash/link/license verification
npm run verify:capabilities # offline optional-package lock verification
npm run smoke:package       # npm pack + clean-home Pi 0.84.2 load smoke
```

Package install, postinstall, and runtime startup never fetch Matt upstream and never install optional capability packages.

See [`docs/phase-1.md`](docs/phase-1.md), [`docs/upstream-sync.md`](docs/upstream-sync.md), and the accepted ADRs under [`docs/adr/`](docs/adr/).

## Managed artifacts

- `vendor/mattpocock-skills/` — immutable exact source snapshot;
- `generated/skills/` — the only skill tree loaded by the package;
- `generated/catalog.json` — deterministic runtime/catalog metadata;
- `matt-core.lock.json` — source and generated hashes;
- `capabilities.lock.json` — exact provenance for eight optional ecosystem packages;
- `reports/upstream-impact.md` — human-readable sync impact report.

## License

Harness code is MIT licensed. Generated Matt skill content remains copyright Matt Pocock and is distributed under the upstream MIT license in `licenses/mattpocock-skills-LICENSE`.
