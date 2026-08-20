# ADR-0004: Task và subagent semantics

- **Status:** Accepted
- **Decision date:** 2026-08-20
- **Deciders:** pi-matt maintainers
- **Scope:** Delegation, concurrency, child isolation

## Context

Một số Matt skills yêu cầu subagents, parallel review, background research và isolated contexts. Pi cố ý không ship một subagent semantics duy nhất. Official Pi example chứng minh pattern spawn separate `pi` process, JSON event stream, model/thinking inheritance, abort propagation, bounded parallelism và output caps.

Nếu harness phụ thuộc trực tiếp vào schema/roles/state của một third-party task package, Matt workflow semantics sẽ thay đổi theo backend. “Read-only” cũng không thể chỉ là frontmatter nếu child vẫn có unrestricted `bash`.

## Decision

### 1. Harness sở hữu canonical `task` contract

Harness đăng ký canonical tool tên `task`. Skills chỉ nói về intent và role; backend không được lộ schema riêng ra public contract.

Conceptual normalized request:

```ts
interface TaskRequest {
  mode: "single" | "parallel" | "background";
  tasks: Array<{
    role: "explore" | "research" | "reviewer" | "worker";
    prompt: string;
    cwd?: string;
    readonly?: boolean;
    skills?: string[];
  }>;
}
```

Exact TypeBox shape có thể được tinh chỉnh nếu không đổi semantics. `single` shorthand có thể được normalize thành `tasks[]`.

### 2. Rollout semantics

- First implementation hỗ trợ foreground `single` và `parallel`.
- `background` bị disabled trong first MVP; request phải trả `unsupported/degraded`, không giả non-blocking behavior.
- Background chỉ được enable khi có durable registry, status/result/cancel, observability và delivery tests.
- Mutating background tasks chỉ được enable cùng worktree isolation.

### 3. Default backend

Internal backend bắt đầu từ official Pi subprocess pattern:

- direct process spawn, `shell: false`;
- `pi --mode json -p --no-session`;
- exact canonicalized `cwd`;
- current model/provider và thinking level được kế thừa nếu role không override;
- exact tool/skill/extension inputs thay vì clone parent active set;
- capture JSON events, final messages, usage, stop reason, stderr và exit code;
- propagate AbortSignal, terminate process tree theo bounded policy;
- temp system prompt file dùng mode `0600` và được cleanup.

SDK có thể dùng cho eval hoặc backend experiment, nhưng không được thay đổi public contract hay capability boundaries.

### 4. Role capability profiles

| Role | Mục đích | Default capabilities |
| --- | --- | --- |
| `explore` | local repository mapping | bounded read + source navigation; no web/write/shell/task/ask/peer |
| `research` | primary external/local sources | bounded read + source navigation + approved web provider; no write/task/ask/peer |
| `reviewer` | independent Standards hoặc Spec review | bounded read + constrained Git-read primitive; no mutating shell/write/task/ask/peer |
| `worker` | bounded implementation | read + explicitly authorized mutation capability trong exact checkout/worktree; no recursive task/ask/peer |

Toolsets được tạo bằng allowlist. Không dùng cách “inherit mọi parent tool rồi subtract vài tool”. `bash` không được coi là read-only.

### 5. Recursive delegation và UI boundary

- Child **KHÔNG ĐƯỢC** có `task` tool.
- Child/background/reviewer **KHÔNG ĐƯỢC** gọi `ask_user`.
- Nếu child cần quyết định, result trả `questions_for_parent[]`; parent mới hỏi user và có thể re-dispatch.
- Child không được tự enable web, peer, alternate edit, compaction hoặc provider package.

### 6. Trust và resource loading

- Child cwd phải được canonicalize và nằm trong authorized workspace/worktree.
- Parent project trust phải được truyền explicit thành `--approve` hoặc `--no-approve`; không dựa vào global default mơ hồ.
- Project-local child agents/prompts không được load chỉ vì tồn tại.
- Child nhận exact generated Matt skill paths cần cho task.
- Untrusted project content vẫn là untrusted prompt input kể cả khi read-only.

### 7. Concurrency và writer ownership

Default limits:

- tối đa 4 concurrent read-only tasks;
- tối đa 1 writer trên một checkout;
- parent-only writes cho delegated research trong MVP;
- mutating background worker phải sở hữu separate worktree;
- abort/error của một child phải được report với đúng task identity;
- parallel result order phải map ổn định về input order dù completion order khác nhau.

Implementation có thể đặt max tasks/request thấp hơn official example; tăng limits là config/release decision và phải có pressure tests.

### 8. Output và verification

- Model-visible result cap mặc định 50 KB / 2,000 lines cho mỗi task hoặc stricter configured bound.
- Truncation phải báo bytes/lines omitted và giữ full output trong protected runtime file/details.
- Child result là evidence/proposal, không tự được coi là success.
- Parent phải verify paths, claims, commands, diffs và artifacts trước khi synthesize hoặc merge.

### 9. Code-review invariant

`code-review` phải dispatch đúng hai isolated reviewers trên cùng fixed point/diff:

1. Standards axis;
2. Spec axis.

Hai tasks chạy parallel, nhận prompt/source riêng, và parent trình bày hai headings riêng. Không merge hoặc rerank findings giữa hai axes.

### 10. Alternate backends

`pi-task` chỉ có thể là optional alternate backend sau MVP.

- Direct `pi-task` và internal `task` không được active đồng thời.
- Adapter phải map exact roles, skills, tools, trust, cwd, state và delivery semantics.
- Backend state không trở thành canonical Matt state.
- Backend phải chứng minh restore/restart/tree-switch delivery correctness.

## Consequences

### Positive

- Matt semantics không phụ thuộc package/backend cụ thể.
- Read-only và writer boundaries có thể test được.
- Code review parallelism có fixed behavioral contract.
- Model/provider portability được giữ bằng inheritance.

### Costs

- Internal process orchestration, cancellation và output handling cần implementation đáng kể.
- Background/worktree fidelity bị defer và phải được báo degraded.
- Exact child capability injection phức tạp hơn subtract-based inheritance.

## Rejected alternatives

- **Dùng direct `pi-task` làm core:** tool collision, role/tool/state semantics không trùng và readonly có thể vẫn có `bash`.
- **In-process shared context:** không tạo isolated context window và làm cancellation/state coupling khó hơn.
- **Prompt-only readonly:** shell vẫn có thể mutate.
- **Nhiều writers trên cùng checkout:** race và lost changes.
- **Background Promise không registry:** hidden execution, không status/cancel/durable delivery.
- **Hardcode model IDs cho roles:** không portable và có thể thiếu auth.

## Verification gates

- Single và parallel dispatch; stable result association.
- Max task/concurrency enforcement.
- Model/thinking inheritance.
- Exact child tool allowlists; no `task`/`ask_user` in children.
- Read-only roles không có shell/mutator bypass.
- Cwd/trust propagation và path containment.
- Abort, timeout, stderr, non-zero exit và stop reason reporting.
- Temp prompt permission/cleanup.
- 50 KB/2,000-line output behavior và full-output protection.
- One-writer lease enforcement.
- Code-review two-axis behavioral eval.
- Alternate backend collision và restore/delivery tests trước enablement.

## Related decisions

- [ADR-0003](0003-canonical-state.md)
- [ADR-0005](0005-safety-and-authorization.md)
- [ADR-0007](0007-capability-provider-seams.md)
