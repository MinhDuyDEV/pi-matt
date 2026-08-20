# Architecture Decision Records

Thư mục này chứa các quyết định kiến trúc có tính chuẩn tắc cho `pi-matt`.

## Thẩm quyền

- Tài liệu [`pi-matt-harness-architecture-analysis.md`](../pi-matt-harness-architecture-analysis.md) cung cấp phân tích và bối cảnh.
- ADR có trạng thái **Accepted** là contract kiến trúc dùng để implement và review.
- Nếu tài liệu phân tích và một ADR Accepted mâu thuẫn, ADR Accepted được ưu tiên.
- Thay đổi làm đảo ngược một quyết định Accepted phải tạo ADR mới với trường `Supersedes`; không được âm thầm sửa ý nghĩa quyết định cũ.

## Từ khóa chuẩn tắc

- **PHẢI / KHÔNG ĐƯỢC**: invariant bắt buộc.
- **NÊN / KHÔNG NÊN**: mặc định mạnh; ngoại lệ phải được giải thích trong code review.
- **CÓ THỂ**: lựa chọn implementation không làm thay đổi contract.

## Vòng đời trạng thái

- **Proposed**: đang thảo luận, chưa phải release gate.
- **Accepted**: đã chốt và phải được implementation tuân thủ.
- **Superseded**: được thay thế bởi ADR mới.
- **Deprecated**: vẫn mô tả lịch sử nhưng không còn là hướng cho code mới.

## Phase 0 — quyết định đã chốt

| ADR | Quyết định | Trạng thái |
| --- | --- | --- |
| [ADR-0001](0001-matt-core-and-generated-overlays.md) | Matt core ownership và generated overlays | Accepted |
| [ADR-0002](0002-invocation-bridge-and-boundary.md) | Invocation bridge và ranh giới user/model | Accepted |
| [ADR-0003](0003-canonical-state.md) | Canonical state và artifact model | Accepted |
| [ADR-0004](0004-task-and-subagent-semantics.md) | Task/subagent semantics | Accepted |
| [ADR-0005](0005-safety-and-authorization.md) | Safety và authorization policy | Accepted |
| [ADR-0006](0006-upstream-sync-and-release.md) | Upstream sync và release policy | Accepted |
| [ADR-0007](0007-capability-provider-seams.md) | Capability-provider seams và third-party adoption | Accepted |

## Invariant dùng chung

1. Matt skills sở hữu workflow, vocabulary, skill graph và artifact conventions.
2. Pi sở hữu runtime, TUI, session, tool và extension APIs.
3. Harness chỉ sở hữu compatibility, governance, safety, delegation, diagnostics và verification.
4. `vendor/` là immutable snapshot; runtime đọc `generated/skills/`.
5. User/model invocation class là boundary được enforce bằng code ở mọi invocation bridge do harness sở hữu.
6. Project trust là input-loading guard, không phải sandbox hay blanket authorization.
7. Minimal profile không hard-depend vào optional ecosystem packages và không tự bật network, browser, alternate edit, peer hoặc compaction behavior.
8. Parent giữ canonical state; child result chỉ là evidence/proposal cho tới khi parent verify.
9. Không hardcode model/provider; child mặc định kế thừa active model và thinking level.
10. Không claim behavior support nếu chưa có behavioral eval tương ứng.

## Quy trình thêm hoặc thay đổi ADR

Mỗi ADR mới PHẢI có:

- status và decision date;
- context/problem;
- quyết định chuẩn tắc;
- consequences và alternatives;
- verification/release gates;
- liên kết tới ADR bị supersede, nếu có.

Clarification không đổi semantics có thể sửa ADR hiện tại. Thay đổi public invocation, state, safety, provider hoặc task semantics phải tạo ADR mới.
