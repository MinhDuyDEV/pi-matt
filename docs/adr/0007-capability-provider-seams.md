# ADR-0007: Capability-provider seams và third-party adoption

- **Status:** Accepted
- **Decision date:** 2026-08-20
- **Deciders:** pi-matt maintainers
- **Scope:** Optional packages, profiles, provider governance

## Context

Matt workflows cần questionnaire, source navigation, web research, editing, delegation, compaction hoặc peer messaging ở các mức khác nhau. Nhiều Pi packages cung cấp primitive hữu ích, nhưng package presence không giải quyết Matt invocation classes, parent-only UI, path containment, authorization, writer ownership hoặc canonical state.

Nếu generated skills gọi package names trực tiếp hoặc load order quyết định tool owner, workflow sẽ bị coupling vào vendor và security policy có thể thay đổi âm thầm.

## Decision

### 1. Skills phụ thuộc capability, không phụ thuộc package

Generated skills và adapters chỉ mô tả intent. Harness-owned registry chọn provider đã qua compatibility và policy.

Seams tối thiểu:

- `QuestionnaireProvider`
- `SourceNavigationProvider`
- `WebResearchProvider`
- `EditProvider`
- `TaskBackend`
- `CompactionProvider`
- `PeerMessagingProvider`

Canonical public tool names/semantics do harness sở hữu; provider-specific schema không được leak vào skill text.

### 2. Capability state và provenance

```ts
type CapabilityState =
  | "disabled"
  | "missing"
  | "incompatible"
  | "degraded"
  | "ready";

interface CapabilityContext {
  cwd: string;
  projectTrusted: boolean;
  interactive: boolean;
  parentSession: boolean;
  background: boolean;
  readonly: boolean;
  writerIsolation: "parent-only" | "worktree" | "none";
}

interface CapabilityDescriptor {
  id: string;
  provider: string;
  version?: string;
  provenance: "harness" | "pi-package" | "external-binary";
  state: CapabilityState;
  reason?: string;
}
```

Doctor phải hiển thị state, exact provider/version/provenance, active profile, collision và degraded reason.

### 3. Mandatory provider pipeline

Mọi provider call phải:

1. resolve profile và project trust;
2. kiểm tra parent/child/background/readonly/writer context;
3. verify provider provenance, exact compatibility và tool-name ownership;
4. normalize/validate path, URL, provider và other arguments;
5. enforce side-effect, privacy, output và concurrency policy;
6. invoke provider;
7. redact/cap output và attach provenance.

Nếu package tự đăng ký tool trực tiếp, harness `tool_call` interception vẫn phải áp dụng equivalent policy. Tool xuất hiện trong `pi.getAllTools()` không có nghĩa capability được authorized.

### 4. Managed profiles

| Profile | Capability set | Default |
| --- | --- | --- |
| `minimal` | generated Matt skills, `skill`, aliases, doctor, Pi built-ins | **Default** |
| `interactive` | `minimal` + parent-only questionnaire nếu ready + bounded source navigation nếu ready | Recommended |
| `research` | `interactive` + explicitly approved minimal web provider | Opt-in |
| `guarded-edit` | `interactive` + hardened mutation provider | Opt-in sau gates |
| `task-alternate` | thay internal task backend bằng verified adapter | Experimental |
| `context-experimental` | isolated/manual alternate compaction | Experimental |
| `herdr-collab` | peer messaging với one-writer governance | Experimental |

Profile là policy declaration, không phải “install everything” bundle.

### 5. Adoption classification cho audited packages

| Package/repository | Classification | Default |
| --- | --- | --- |
| `@mrclrchtr/supi-ask-user` | Recommended companion | parent interactive only khi exact artifact compatible |
| `@sting8k/pi-srcwalk` | Recommended design/source | không load direct nếu harness wrapper active |
| `srcwalk` | Recommended pinned external capability | auto-detect exact allowed version qua guarded wrapper |
| `pi-web-access` | Optional/hardened research provider | Off |
| `pi-snap-edit` | Optional/hardened edit provider | Off; Pi built-in edit remains default |
| `@heyhuynhgiabuu/pi-task` | Reference / alternate backend | Off; mutually exclusive với internal `task` |
| `@sting8k/pi-vcc` | Deferred experimental compaction | Off; Pi default compaction |
| `@sting8k/pi-peer` | Deferred HerdR-only collaboration | Off |

Không package nào trong danh sách này là hard dependency của minimal core.

### 6. Parent/child capability boundaries

- `ask_user`: parent interactive only; child/headless trả questions về parent hoặc plain-text fallback.
- source navigation: child read-only role có thể dùng guarded provider trong assigned workspace.
- web: chỉ `research` role với approved profile/provider; không browser cookies/auth profile/local video mặc định.
- edit: không có trong read-only/background roles; writer provider bound vào exact worktree/root.
- task: không có trong child toolset.
- peer: không truyền authorization hoặc writer lease.
- compaction: child/project prompt không được thay session-level provider.

### 7. Collision and ownership

- Hai providers không được active dưới cùng canonical tool name nếu không có explicit routing.
- Core collision policy mặc định `error`.
- Direct `pi-task` + internal `task` bị cấm.
- Direct `pi-srcwalk` + harness `srcwalk` wrapper bị cấm.
- Duplicate `ask_user`, edit hoặc web providers phải fail clearly thay vì load-order wins.
- `sourceInfo` là provenance authority cho Pi tools/commands.

### 8. Package/install policy

- Core không auto-install, auto-enable hoặc chạy optional package postinstall.
- Recommended capability setup phải dùng exact pinned artifact, preview side effects và confirmation.
- Optional package không được tự thay model/provider/theme/trust/active tools/compaction defaults.
- Exact metadata nằm trong `capabilities.lock.json`, tách core lock.
- Config project-local chỉ có hiệu lực khi project trusted.

### 9. Provider-specific minimums

#### Questionnaire

- one active form/session;
- 1–10 related questions;
- stable ids and recommendation values;
- `needs_discussion` không được coi là acceptance;
- no-UI fallback rõ ràng.

#### Source navigation

- direct argv spawn, no shell;
- workspace containment;
- reject `--no-budget`;
- clamp command count, concurrency, timeout, stdout/stderr và model-visible output;
- wrapper và binary version pin cùng nhau.

#### Web

- zero egress khi profile disabled;
- explicit provider/tool allowlist;
- SSRF/redirect/private-network controls;
- cookies/auth/local video/curator/paid fallback off mặc định;
- output provenance và redaction.

#### Edit

- path/realpath/symlink containment;
- guarded proposal, identity recheck và writer lease;
- crash-safe same-directory atomic commit trước promotion;
- current `pi-snap-edit` peer/path/atomic gaps phải được giải quyết trước enablement.

#### Alternate task/compaction/peer

- public semantics không đổi;
- state remains non-canonical;
- explicit isolated profile;
- restore/privacy/one-writer/prompt-injection tests tùy capability.

## Consequences

### Positive

- Workflow không bị khóa vào package names.
- Có thể degrade rõ ràng khi provider thiếu.
- Optional ecosystem innovation vẫn dùng được mà governance nằm ngoài provider.
- Minimal core giữ surface nhỏ và không thêm implicit egress.

### Costs

- Cần registry, adapters, locks, doctor và cross-extension tests.
- Một package tốt vẫn có thể bị giữ Off cho tới khi integration gates pass.
- Duplicate tools không thể dựa vào Pi load order để “tự giải quyết”.

## Rejected alternatives

- **Hard-depend toàn bộ 8 packages:** tăng supply-chain, collision và privacy/mutation surface.
- **Skills gọi trực tiếp package tool names:** coupling workflow vào vendor schema.
- **Presence means authorized:** package discovery không phải policy decision.
- **Auto-enable web/edit/compaction/peer:** surprise egress hoặc session/mutation semantics drift.
- **Load two providers cùng canonical name:** load order trở thành security policy.
- **Dùng `workspace_group`/mailbox như task/worktree isolation:** semantics không tương đương.

## Verification gates

- Clean minimal profile chạy khi không có optional packages.
- Zero optional capability network egress trong disabled profiles.
- Capability states/provenance/collisions hiển thị trong doctor.
- Duplicate canonical tool names fail deterministically.
- Parent/child role allowlists được test cross-extension.
- Exact npm integrity/source-artifact status được verify trước supported classification.
- Questionnaire no-UI/child behavior tests.
- Source-navigation path/budget/output/version tests.
- Web SSRF/privacy/provider tests trước research profile.
- Edit symlink/atomic/concurrency/Pi compatibility tests trước guarded-edit.
- Alternate task restore/delivery và compaction/peer experimental gates.

## Related decisions

- [ADR-0004](0004-task-and-subagent-semantics.md)
- [ADR-0005](0005-safety-and-authorization.md)
- [ADR-0006](0006-upstream-sync-and-release.md)
