# Phase 1 — reproducible core

Phase 1 is implemented as packaging and provenance infrastructure. It deliberately makes no behavioral compatibility claim for Matt workflows.

## Shipped boundary

- Pi package metadata loading only `dist/extensions/index.js` and `generated/skills/`.
- Exact Matt snapshot `885e2ca4d842d139e9aef4e48d366c63cb1b8013` (upstream `1.2.3`).
- Exactly 25 promoted skills: 14 user-invoked and 11 model-invoked.
- Deterministic, byte-identical Phase 1 generation with no adapter blocks.
- Core and capability provenance locks with committed JSON Schemas.
- Static checks for frontmatter, OpenAI sidecars, invocation policy, relative references, file modes, hashes, licenses, inventory, and regeneration.
- `/matt-version` provenance command.
- Tarball and clean-home RPC smoke against Pi `0.84.2`.
- Node 22 and Node 24 CI targets, plus a latest-compatible Pi package lane.

## Capability-audit outcomes

All eight optional packages remain disabled and behavior-unverified. The lock records two notable provenance facts rather than smoothing them over: `@mrclrchtr/supi-ask-user@5.0.0` was audited at a later source commit than the npm SLSA artifact commit (`sourceMatchesArtifact: differs`), and `@sting8k/pi-vcc@0.6.0` has no declared license in its npm metadata (`licenseStatus: unverified`).

## Explicitly absent

Phase 1 does not implement the model-callable `skill` bridge, plain aliases, `/clear`, Pi-specific adapters, `task`, capability activation, safety/authorization runtime, or doctor. Optional packages in `capabilities.lock.json` are disabled provenance records only.

## Release gate

```bash
npm ci --ignore-scripts
npm run check
```

`npm run check` builds, runs unit/schema/static tests, verifies both locks, creates the publish tarball, installs its extracted contents into an empty Pi home, checks the exact 25-skill command inventory, and executes `/matt-version` through Pi RPC.
