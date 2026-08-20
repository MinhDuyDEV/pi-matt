# ADR-0006: Upstream sync và release policy

- **Status:** Accepted
- **Decision date:** 2026-08-20
- **Deciders:** pi-matt maintainers
- **Scope:** Provenance, generation, CI, release

## Context

Matt upstream có thể đi trước plugin version/tag và thay đổi invocation wording, frontmatter hoặc cross-skill dependencies. Version string một mình không xác định content. Optional ecosystem packages cũng có thể có source HEAD khác npm artifact thực tế.

Một managed adapter chỉ đáng tin khi exact source, generated output và published tarball có thể được truy vết và tái tạo.

## Decision

### 1. Initial pinned baselines

- Matt repository: `https://github.com/mattpocock/skills`
- Initial exact commit: `885e2ca4d842d139e9aef4e48d366c63cb1b8013`
- Observed upstream version: `1.2.3`
- Pi development baseline: `0.84.2`
- Runtime matrix target: Node 22 và Node 24

Moving bất kỳ baseline nào phải là explicit reviewed change; không follow `main` hoặc floating npm version.

### 2. Core lock

`matt-core.lock.json` phải chứa tối thiểu:

- schema version;
- repository URL, requested ref và resolved commit;
- upstream/plugin version string;
- promoted manifest hash;
- promoted inventory;
- per-skill upstream path, invocation class, upstream hash, generated hash và adapter IDs;
- generation/tool version nếu output phụ thuộc vào nó.

Lock là package artifact và input cho `/matt-version`/doctor.

### 3. Deterministic sync pipeline

Sync exact ref phải thực hiện theo thứ tự reviewable:

1. fetch exact ref vào temporary directory;
2. verify resolved commit;
3. đọc `.claude-plugin/plugin.json`;
4. validate promoted paths unique và tồn tại;
5. parse mọi `SKILL.md` bằng real YAML parser;
6. validate name, description và invocation;
7. cross-check sidecar invocation policy;
8. copy promoted directories, manifest và license vào vendor;
9. apply deterministic adapters;
10. generate catalog và compatibility report;
11. hash source/generated files;
12. run static/integration/package tests;
13. produce human-readable upstream impact diff;
14. run affected behavioral evals;
15. commit sync như một atomic reviewable change.

Sync phải fail trước khi thay working artifacts nếu validation không pass.

### 4. Change-impact report

Mỗi sync report phải nêu:

- added/removed/renamed skills;
- invocation class hoặc description changes;
- cross-skill call changes;
- new bare slash references;
- task/background/worktree assumptions;
- file-write and executable/script changes;
- Git/external mutation, secret, web/browser/tracker assumptions;
- adapter target drift/conflict;
- license/provenance changes.

Text scan chỉ là triage signal, không thay human review.

### 5. Generated artifacts và package policy

- Generated bundle được commit hoặc tạo trong release build theo một reproducible path, và tarball phải ship final artifacts.
- Runtime/postinstall không fetch upstream.
- `npm pack` inventory được snapshot/test.
- Clean-home smoke test cài exact tarball và load package trên pinned Pi baseline.
- Package không tự sửa global Pi model/provider/theme/trust/compaction defaults.

### 6. Separate optional capability lock

`capabilities.lock.json` tách khỏi core lock. Mỗi supported/known package entry phải ghi:

- exact npm version và dist integrity;
- source repo, tag/commit và artifact/source match status;
- engines và peer dependencies;
- packed inventory/size và license;
- registered tools/commands/extensions;
- config/env paths;
- filesystem/process/network side effects;
- compatibility matrix và last verified date.

Source checkout không được dùng làm proof cho npm artifact nếu chưa so sánh tarball.

### 7. Release versioning

Harness semver độc lập với Matt version:

- patch: bug fix không đổi public contract;
- minor: thêm backward-compatible adapter/capability;
- major: đổi invocation, canonical state, task hoặc safety semantics.

Promote optional provider từ experimental lên supported phải qua package-smoke, cross-extension và behavioral gates, dù core API không đổi.

### 8. Release gates

Core release cần:

- static catalog/hash/link/license tests;
- generation byte-identity test;
- integration tests cho changed adapters/runtime;
- `npm pack` + clean-home Pi load smoke;
- Pi `0.84.2` và latest-compatible lane;
- Node 22/24 lane;
- behavior eval cho mọi adapter-affecting change;
- readable version/provenance output;
- no unexpected network/install side effect.

Không gọi static metadata test là behavior proof.

### 9. Rollback và auditability

- Mỗi upstream sync nên là một commit/PR có lock, vendor, generated và reports cùng nhau.
- Rollback phải có thể quay về previous exact core commit bằng source-control revert.
- Release artifacts phải lưu provenance đủ để tái tạo hoặc điều tra.
- Unknown/unverified fields phải được ghi `unverified`, không điền placeholder như fact.

## Consequences

### Positive

- Có thể xác định chính xác code/prompt nào đang chạy.
- Upstream churn không silently đổi release.
- Published package và audited source được phân biệt rõ.
- Regressions có thể bisect/rollback.

### Costs

- Sync không còn là thao tác copy đơn giản.
- Behavioral eval và package matrix làm release chậm hơn.
- Locks cần bảo trì cho cả core và optional providers.

## Rejected alternatives

- **Track upstream `main`:** content thay đổi ngoài release process.
- **Chỉ lock version `1.2.3`:** upstream commit có thể đi trước tag/version.
- **Fetch trong postinstall:** không reproducible và thêm network/supply-chain risk.
- **Audit repository HEAD rồi claim npm behavior:** source/artifact có thể lệch.
- **Một lock cho core và mọi optional provider:** làm core provenance bị coupling với experimental packages.
- **Chỉ static tests:** không chứng minh model thực hiện skill composition/boundary.

## Verification gates

- Sync exact ref tạo đúng resolved commit.
- Manifest/inventory/hash drift làm CI fail.
- Re-generation byte-identical.
- Human-readable impact report có đủ category.
- Clean tarball install không cần upstream network.
- `/matt-version` hiển thị harness, Pi baseline, Matt version/commit, counts và capability lock schema.
- Optional package claims có exact integrity và artifact status.
- Behavior eval artifacts ghi prompt/model/Pi/core commit/tool trace.

## Related decisions

- [ADR-0001](0001-matt-core-and-generated-overlays.md)
- [ADR-0002](0002-invocation-bridge-and-boundary.md)
- [ADR-0007](0007-capability-provider-seams.md)
