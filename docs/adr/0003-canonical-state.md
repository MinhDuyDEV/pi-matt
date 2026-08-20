# ADR-0003: Canonical state và artifact model

- **Status:** Accepted
- **Decision date:** 2026-08-20
- **Deciders:** pi-matt maintainers
- **Scope:** Project state, runtime state, persistence

## Context

Matt skills đã định nghĩa nơi lưu domain language, ADRs, tracker instructions, specs/tickets và code lineage. Pi đã có JSONL session tree cho conversation history. Một số harness khác tạo thêm `.pi/artifacts/*`, writable memory hoặc task registries trong repository; nếu áp dụng đồng thời, cùng một decision hoặc plan có nhiều source of truth và sẽ drift.

Harness vẫn cần mechanics config, provenance locks và runtime task metadata, nhưng những dữ liệu này không được thay thế project artifacts do Matt workflow sở hữu.

## Decision

### 1. Source-of-truth map

| State | Canonical source |
| --- | --- |
| Domain vocabulary | `CONTEXT.md` / `CONTEXT-MAP.md` |
| Architectural decisions của project | `docs/adr/` hoặc context-local ADR directory |
| Issue tracker operations | `docs/agents/issue-tracker.md` |
| Triage labels | `docs/agents/triage-labels.md` |
| Domain documentation layout | `docs/agents/domain.md` |
| Specs, tickets, maps | Configured tracker hoặc `.scratch/` theo setup |
| Code lineage, branches, commits | Git |
| Conversation history | Pi JSONL session tree |
| Harness mechanics config | global `~/.pi/agent/pi-matt.json` và trusted project `.pi/pi-matt.json` |
| Matt core provenance | package `matt-core.lock.json` |
| Optional capability provenance | package `capabilities.lock.json` |
| Background task runtime | `~/.pi/agent/pi-matt/tasks/<session-id>/<task-id>/` |
| Provider caches/registries/mailboxes | Provider runtime state only; không canonical |

### 2. Không tạo lifecycle state cạnh tranh

Core/MVP **KHÔNG ĐƯỢC** tạo mặc định:

```text
.pi/artifacts/TODO.md
.pi/artifacts/PLAN.md
.pi/artifacts/PROGRESS.md
.pi/artifacts/DECISIONS.md
.pi/MEMORY.md
```

Harness cũng không tạo writable project memory database. Durable project knowledge phải đi vào glossary, ADR, spec/ticket, code/docs phù hợp hoặc Git history.

### 3. Parent owns canonical writes

- Delegated child trả evidence, report, proposal, diff hoặc commit/ref theo contract.
- Parent phải đọc, verify và quyết định canonical write/merge.
- Trong MVP, delegated research là parent-only write.
- Background task completion không được tự inject như authorization để sửa source of truth.
- Provider state hoặc child transcript không được coi là accepted project decision.

### 4. Runtime state tách khỏi source tree

Task runtime state mặc định nằm ngoài repository:

```text
~/.pi/agent/pi-matt/tasks/<session-id>/<task-id>/
```

Yêu cầu:

- directory mode mục tiêu `0700`;
- prompt/output files có dữ liệu nhạy cảm dùng mode mục tiêu `0600`;
- key theo session và project identity;
- có retention/cleanup policy;
- không trở thành input workflow canonical nếu parent chưa promote rõ ràng.

Worktree tạm, logs, full truncated outputs và scheduler metadata cũng là runtime artifacts, không phải project artifacts.

### 5. Harness config chỉ chứa mechanics

`.pi/pi-matt.json` chỉ được mô tả behavior của harness như aliases, delegation limits, safety policies và enabled capability profiles. Nó **KHÔNG ĐƯỢC** duplicate tracker commands, domain vocabulary, spec content hoặc task status.

Precedence:

1. package defaults;
2. global `~/.pi/agent/pi-matt.json`;
3. trusted project `.pi/pi-matt.json`;
4. explicit CLI overrides nếu được thêm sau.

Project config chỉ được đọc khi `ctx.isProjectTrusted()` là true.

### 6. Session phase mapping

| Matt concept | Pi mapping |
| --- | --- |
| Continue | current Pi session |
| `/clear` | new Pi session qua compatibility command |
| `/handoff` | Matt handoff skill |
| Subagent | canonical `task` tool |
| `/compact` | Pi native compaction |

Harness không thay Pi compaction provider trong default profile và không dùng session recall làm canonical project memory.

### 7. Mutation ownership

- Một checkout chỉ có tối đa một active writer lease.
- Read-only children có thể chạy song song nhưng không ghi canonical state.
- Mutating background child phải ở isolated worktree và trả diff/ref cho parent.
- External tracker writes vẫn tuân safety/approval, kể cả tracker là canonical source.

## Consequences

### Positive

- Mỗi khái niệm có một source of truth rõ ràng.
- Matt workflow và Pi session model không bị một lifecycle thứ hai lấn át.
- Runtime task cleanup không pollute repository.
- Provider packages có thể thay đổi mà không làm mất canonical project history.

### Costs

- Parent phải synthesize/promote child output thay vì auto-accept.
- Một số convenience UI/state từ package bên ngoài không thể dùng làm authoritative state.
- Cần mapping và cleanup rõ ràng cho runtime files.

## Rejected alternatives

- **Pikit `.pi/artifacts` lifecycle:** cạnh tranh trực tiếp với specs/tickets/ADRs của Matt.
- **Writable `.pi/MEMORY.md` hoặc database:** tạo thêm durable truth và privacy surface.
- **Dùng task package registry làm project tracker:** backend-specific và không portable.
- **Để child research ghi thẳng report trong shared checkout:** tạo writer race và ownership mơ hồ.
- **Lưu runtime logs trong repository:** pollute source tree và dễ leak secrets.

## Verification gates

- Minimal flow không tạo `.pi/artifacts/*` hoặc `.pi/MEMORY.md`.
- Runtime tasks không ghi state vào source tree.
- Project config bị ignore khi project untrusted.
- Setup chọn đúng Matt artifacts và không duplicate source-of-truth data vào harness config.
- Child output chỉ được promote sau parent verification.
- Task/worktree cleanup không xóa canonical project artifacts.
- Optional provider state được doctor mô tả là non-canonical.

## Related decisions

- [ADR-0004](0004-task-and-subagent-semantics.md)
- [ADR-0005](0005-safety-and-authorization.md)
- [ADR-0007](0007-capability-provider-seams.md)
