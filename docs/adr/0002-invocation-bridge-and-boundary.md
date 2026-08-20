# ADR-0002: Invocation bridge và ranh giới user/model

- **Status:** Accepted
- **Decision date:** 2026-08-20
- **Deciders:** pi-matt maintainers
- **Scope:** Skills, commands, model tools

## Context

Matt skills có một invocation axis duy nhất:

- **user-invoked:** chỉ human khởi tạo; upstream đặt `disable-model-invocation: true`;
- **model-invoked:** human hoặc model đều có thể khởi tạo.

Invariant upstream là một user-invoked skill có thể gọi model-invoked skills, nhưng không skill nào được gọi một user-invoked skill khác. Upstream còn dùng câu lệnh chuẩn “Call the Skill tool”, trong khi Pi native chỉ quảng bá skills để model dùng `read` và cung cấp human command `/skill:name`; Pi không có model-callable tool tên `skill`.

Nếu bridge chỉ dựa vào prompt, model có thể gọi sai invocation class hoặc chỉ nói rằng nó sẽ gọi skill mà không thực sự load nội dung.

## Decision

### 1. Invocation classification là invariant

- Generated catalog phải giữ exact invocation class từ upstream frontmatter.
- Sync-time validation phải cross-check `disable-model-invocation` với `agents/openai.yaml` policy khi sidecar tồn tại.
- Adapter **KHÔNG ĐƯỢC** đổi user-invoked thành model-invoked hoặc ngược lại.
- Mọi harness-owned resolver/bridge phải enforce boundary bằng code, không chỉ bằng instruction text.

Boundary này là contract của các invocation mechanism do harness sở hữu; Pi vẫn là local agent có generic filesystem tools, không phải sandbox. Release claim phải mô tả đúng phạm vi enforcement thay vì quảng cáo một security boundary rộng hơn implementation.

### 2. Canonical model-callable `skill` tool

Harness sẽ đăng ký đúng một custom tool canonical tên `skill`:

```ts
skill({
  name: string,
  arguments?: string
})
```

Semantics bắt buộc:

1. resolve exact `name` từ generated catalog;
2. một tool call chỉ được load một skill;
3. unknown name trả lỗi hữu ích và chỉ liệt kê model-invoked names;
4. user-invoked entry bị từ chối với hướng dẫn yêu cầu human chạy `/<name>`;
5. đọc generated `SKILL.md`, strip frontmatter và giữ `baseDir`;
6. trả skill envelope trực tiếp trong tool result;
7. append arguments trong section phân biệt rõ;
8. details chứa path/hash/provenance dùng cho diagnostics;
9. áp dụng output cap và báo truncation rõ ràng.

Tool **KHÔNG ĐƯỢC** dùng `sendUserMessage()` để tự queue `/skill:name`, vì điều đó tạo user turn giả, thay role semantics và có thể race với sibling tool calls.

### 3. Native Pi skill behavior vẫn được giữ

- 11 model-invoked skills được Pi quảng bá qua progressive disclosure.
- 14 user-invoked skills bị ẩn khỏi model-visible catalog.
- Pi native `/skill:name` vẫn là fallback canonical cho human.
- Custom `skill` tool bổ sung explicit cross-skill composition; nó không thay native discovery.

Expected promoted split cho locked core ban đầu là 14 user / 11 model. Thay đổi split là upstream-impact event cần review và behavioral eval.

### 4. Human command compatibility

Harness sẽ đăng ký plain slash aliases cho toàn bộ promoted catalog:

```text
/<name> -> /skill:<name> [arguments]
```

- Human có thể gọi cả user- và model-invoked skills qua aliases.
- Arguments phải được preserve.
- Alias handler có thể dùng `pi.sendUserMessage(..., { expandPromptTemplates: true })`.
- Khi agent đang streaming, handler phải chọn explicit delivery behavior hoặc từ chối rõ ràng; không được gọi API mơ hồ.
- `/skill:name` luôn được document làm fallback.

### 5. `/clear` compatibility

`/clear` map sang một Pi session mới qua `ctx.newSession()`.

- Không xóa session JSONL cũ.
- Giữ parent-session provenance khi phù hợp.
- Session replacement phải tuân thủ lifecycle của Pi và không dùng stale pre-switch context.
- Khi có queued/unsaved conversational work, interactive mode phải confirm; non-UI không được giả confirmation.

### 6. Collision policy

- Core names `skill`, plain skill aliases và `/clear` dùng default collision policy `error`.
- Harness phải inspect `pi.getCommands()` và `pi.getAllTools()` với `sourceInfo`, không đoán owner từ path/name.
- Numeric suffix behavior của Pi không được xem là resolution hợp lệ cho core aliases.
- Startup/doctor phải báo winner, loser, exact provenance và remediation.

### 7. Prompt guidance tối thiểu

Always-on guidance chỉ mô tả mechanism:

- khi skill yêu cầu “Call the Skill tool”, dùng `skill` một lần cho mỗi exact model-invoked skill;
- user-invoked skill phải được human gọi;
- `ask-matt` vẫn là workflow router duy nhất.

Không inject full catalog hoặc một router thứ hai vào system prompt.

## Consequences

### Positive

- Cross-skill composition có mechanism thật và quan sát được qua tool trace.
- User agency được giữ nguyên.
- Human có UX plain commands trong khi Pi fallback vẫn hoạt động.
- Catalog context chỉ chứa 11 model skills thay vì toàn bộ 25.

### Costs

- Cần custom tool, aliases, collision diagnostics và behavior eval.
- Cần giữ semantics nhất quán giữa native Pi loading và generated content.
- Model portability phải được test trên nhiều provider/tool schema implementations.

## Rejected alternatives

- **Prompt-only “đừng gọi user skills”:** không phải enforcement.
- **Cho `skill` load mọi skill:** phá human/model invariant.
- **Một call nhận nhiều skill names:** lệch upstream composition contract và làm trace khó xác minh.
- **Implement tool bằng queued user message:** thay role semantics.
- **Thêm router `/create`/`/plan`/`/ship`:** cạnh tranh với `ask-matt`.
- **Chỉ dùng native `/skill:name`:** model không thể thực hiện explicit “Call the Skill tool”.

## Verification gates

- 14 user-only skills không xuất hiện trong model-visible catalog; 11 model skills có mặt.
- `skill` load model-invoked skill và preserve baseDir/arguments.
- `skill` hard-deny user-invoked skill.
- Unknown skill error không leak hidden catalog ngoài policy.
- Tool result có provenance và safe truncation.
- 25 aliases tồn tại, truyền arguments và không mơ hồ.
- Collision tests dùng `sourceInfo` và fail rõ ràng.
- `/clear` tạo session mới, không xóa history cũ.
- Behavioral eval chứng minh `grill-me`, `grill-with-docs`, `tdd`, `implement` thực sự gọi tools cần thiết.
- Behavioral eval ép model tự gọi `implement` phải bị block và yêu cầu human invoke.

## Related decisions

- [ADR-0001](0001-matt-core-and-generated-overlays.md)
- [ADR-0005](0005-safety-and-authorization.md)
- [ADR-0006](0006-upstream-sync-and-release.md)
