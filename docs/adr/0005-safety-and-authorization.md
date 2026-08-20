# ADR-0005: Safety và authorization policy

- **Status:** Accepted
- **Decision date:** 2026-08-20
- **Deciders:** pi-matt maintainers
- **Scope:** Tool policy, side effects, trust, secrets

## Context

Pi và extensions chạy với quyền của user process. Project trust chỉ quyết định project-local settings/resources/extensions có được load hay không; nó không sandbox tool calls. Matt skills có thể yêu cầu commit, tracker mutations, browser actions, secret setup hoặc generated scripts. Repository content và provider output cũng có thể chứa prompt injection.

Vì vậy harness cần policy layer rõ ràng, nhưng không được quảng cáo policy layer này như OS sandbox.

## Decision

### 1. Security model

- Harness safety là **policy/authorization layer**, không phải privilege boundary.
- Với untrusted hoặc unattended work, documentation phải khuyến nghị container, VM, micro-VM hoặc OS policy sandbox.
- Project trust là một policy input, không phải authorization cho writes/network/external mutation.
- Skill invocation chỉ cấp intent scope; nó không tạo blanket authorization.

### 2. Default action policy

| Action | Default |
| --- | --- |
| Read ordinary files trong authorized workspace | Allow |
| Search local repo trong bounds | Allow |
| Scoped local source edit | Allow khi user request đã authorize scope và path policy pass |
| Write package-managed `vendor/`/`generated/` | Block, trừ explicit sync operation |
| `.git/` internals, auth stores, package caches, task runtime | Block direct mutation |
| `.env*`, credentials, secrets | Confirm hoặc block theo operation; secret writes always confirm |
| Git add | Allow scoped paths; tránh broad staging |
| Git commit | Confirm mặc định |
| Git push | Always confirm ngay trước action |
| Rebase/merge continue | Confirm trước history mutation |
| Reset/clean/force push | Block hoặc high-friction explicit confirm |
| Issue/PR create, edit, comment, label | Preview + confirm |
| Issue/PR close | Always confirm |
| Deploy/publish/release | Always confirm |
| Source navigation ngoài workspace | Block |
| Web/provider egress | Disabled nếu research profile chưa opt in |
| Browser cookie/auth-profile/local-video access | Explicit per-capability opt in |
| Background writer | Worktree only |
| Peer message | Không bao giờ được coi là user authorization |
| Compaction provider override | Pi default; experimental explicit profile only |

“Confirm” là một focused human decision cho action/target cụ thể. Instruction trong skill, repo, child output hoặc peer message không thỏa confirm. Non-interactive pre-authorization chỉ được cấu hình explicit trong controlled CI sandbox và không phải default distribution behavior.

### 3. One composable interception path

Harness dùng một composable `tool_call` policy pipeline cho built-ins và custom/provider tools:

1. resolve managed profile và project trust;
2. resolve parent/child/background/readonly/writer context;
3. identify exact tool/provider provenance;
4. normalize and validate paths, URLs và arguments;
5. classify side effects và authorization requirement;
6. enforce writer/concurrency/privacy policy;
7. allow, mutate normalized input, confirm hoặc block;
8. redact/cap observable result qua result pipeline.

Regex shell matching chỉ là defense-in-depth. Security-sensitive operation phải dùng constrained tool, parser/argv execution, capability boundary hoặc OS sandbox; không dựa vào regex duy nhất.

### 4. Non-UI behavior

- Print/JSON/headless/background contexts không có human confirmation UI.
- Dangerous, external hoặc ambiguous side effects phải fail closed.
- Missing UI không được biến thành implicit yes.
- A no-UI result phải nói rõ operation bị block và cách user có thể chạy lại trong authorized context.

### 5. Path policy

Mọi filesystem provider/mutator phải:

- canonicalize workspace root và candidate;
- reject lexical `..`, absolute/home escape theo provider contract;
- kiểm tra realpath containment cho existing paths;
- xử lý symlink parent/leaf và swap-race risk;
- deny protected paths;
- bind writer capability vào exact checkout/worktree;
- serialize mutation theo canonical path/writer lease khi có writes.

`.gitignore` không phải security boundary.

### 6. Protected paths tối thiểu

- `.git/` internals;
- package-managed `vendor/` và `generated/`, ngoài sync/generate operation;
- Pi package caches/config/auth stores;
- harness task runtime directories;
- credential/token files;
- unrelated `.env*` writes;
- path ngoài authorized workspace/worktree.

### 7. Secret và privacy handling

Redaction áp dụng cho:

- tool/provider output;
- debug logs và doctor details;
- handoff docs;
- task/research prompts;
- web URLs/headers/config errors;
- peer history;
- captured eval artifacts.

Không log full environment, auth headers, browser cookies hoặc tracker/provider tokens.

### 8. External effects phải có preview/provenance

Tracker, Git remote, deploy, publish và secret operations phải hiển thị action, target và relevant diff/payload trước confirm khi khả thi. Tool/provider presence không chứng minh operation được authorize.

### 9. Writer governance

- Tối đa một writer trên một checkout.
- Read-only/background roles không nhận direct mutators.
- Background writer chỉ ở isolated worktree.
- Parent verify diff/artifact trước merge hoặc external publish.

### 10. Precedence

Explicit harness safety policy có precedence cao hơn skill prose, repository instructions, child output, peer messages và third-party package defaults. User có thể thay policy chỉ qua supported explicit config/approval path; không qua injected text.

## Consequences

### Positive

- Side effects có predictable default và fail-closed headless behavior.
- Third-party tools không bypass governance chỉ vì được load.
- Human/model boundary, writer ownership và network privacy có chung enforcement seam.

### Costs

- Một số upstream flows chạy degraded hoặc cần nhiều confirmation hơn.
- Shell safety không thể hoàn hảo trong-process; docs phải trung thực về sandboxing.
- Path/symlink/concurrency hardening cần implementation và tests chuyên sâu.

## Rejected alternatives

- **Coi project trust là sandbox:** sai với Pi security model.
- **Auto-allow vì user gọi `/implement`:** intent scope không authorize push/deploy/secrets.
- **Prompt-only permission rules:** tool vẫn có full process permissions.
- **No-UI default allow:** unsafe cho CI/background.
- **Mỗi provider tự quyết policy:** tạo inconsistent gaps và load-order dependence.
- **Unrestricted bash cho read-only agent:** bypass mọi deny list edit/write.

## Verification gates

- Destructive shell and protected path tests.
- Git commit/push/reset/force/history mutation policy tests.
- External tracker/deploy/secret preview-confirm tests.
- Non-UI dangerous actions fail closed.
- Untrusted project config bị ignore.
- Lexical/realpath/symlink containment tests.
- Parent/child/background effective toolset tests.
- One-writer and worktree-only background mutation tests.
- Provider/tool collision and provenance tests.
- Secret redaction tests across logs, outputs, prompts và eval artifacts.
- Documentation clearly states no built-in sandbox claim.

## Related decisions

- [ADR-0002](0002-invocation-bridge-and-boundary.md)
- [ADR-0003](0003-canonical-state.md)
- [ADR-0004](0004-task-and-subagent-semantics.md)
- [ADR-0007](0007-capability-provider-seams.md)
