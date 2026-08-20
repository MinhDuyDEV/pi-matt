# Pi-Matt architecture

- **Status:** Phase 1 reproducible core implemented
- **Last updated:** 2026-08-20
- **Detailed analysis:** [`pi-matt-harness-architecture-analysis.md`](pi-matt-harness-architecture-analysis.md)
- **Normative decisions:** [`adr/README.md`](adr/README.md)

## Responsibility split

```text
Matt skills  -> workflow, vocabulary, skill graph, artifact conventions
Pi           -> runtime, TUI, sessions, tools, extensions, package loading
Pi-Matt      -> compatibility, safety, delegation, diagnostics, verification
```

Pi-Matt is a thin compatibility runtime. It must not introduce a competing engineering lifecycle or canonical project state.

## Target architecture

```text
Human
  -> Pi CLI / TUI
     -> Pi-Matt runtime extension
        - plain skill aliases
        - model-callable skill bridge
        - task/delegation runtime
        - safety and authorization gates
        - capability registry
        - doctor/version commands
     -> generated Pi-adapted Matt skills
        -> immutable pinned Matt snapshot
```

## Planes

1. **Core plane** — exact promoted Matt snapshot, license and provenance.
2. **Adapter plane** — deterministic generated skills, catalog and compatibility metadata.
3. **Runtime plane** — `skill`, aliases, `/clear`, `task`, safety and diagnostics.
4. **State plane** — Matt project artifacts, Git, Pi sessions and non-canonical runtime task state.
5. **Governance plane** — locks, sync, tests, behavior evals and release policy.

## Dependency direction

```text
runtime -> generated catalog / policy

generated skills -> vendor snapshot + adapter rules

vendor snapshot -> exact upstream commit
```

`vendor/` and generated package artifacts are not runtime mutation targets.

## Accepted Phase 0 contracts

- [ADR-0001 — Matt core and generated overlays](adr/0001-matt-core-and-generated-overlays.md)
- [ADR-0002 — Invocation bridge and user/model boundary](adr/0002-invocation-bridge-and-boundary.md)
- [ADR-0003 — Canonical state](adr/0003-canonical-state.md)
- [ADR-0004 — Task/subagent semantics](adr/0004-task-and-subagent-semantics.md)
- [ADR-0005 — Safety and authorization](adr/0005-safety-and-authorization.md)
- [ADR-0006 — Upstream sync and release](adr/0006-upstream-sync-and-release.md)
- [ADR-0007 — Capability-provider seams](adr/0007-capability-provider-seams.md)

## Current implementation boundary

Phase 1 now ships:

1. the Pi package skeleton and `/matt-version`;
2. the exact promoted upstream lock and immutable vendor snapshot;
3. deterministic generated catalog/skills with no adapters applied;
4. static/schema/lock validation and a clean-home Pi `0.84.2` tarball smoke;
5. license, NOTICE, capability provenance, Node 22/24 CI, and a latest-compatible Pi lane.

See [`phase-1.md`](phase-1.md). These gates prove reproducible packaging and resource loading, not behavioral compatibility. The runtime, adapter, delegation, and safety features in the target architecture remain later phases.
