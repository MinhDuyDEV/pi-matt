# ADR-0001: Matt core ownership và generated overlays

- **Status:** Accepted
- **Decision date:** 2026-08-20
- **Deciders:** pi-matt maintainers
- **Scope:** Core, adapter, distribution

## Context

`mattpocock/skills` đã định nghĩa một hệ workflow thống nhất gồm tên skill, invocation class, cross-skill composition, vocabulary và artifact conventions. Pi có native Agent Skills discovery nhưng không cung cấp toàn bộ mechanism mà upstream giả định. Nếu sửa trực tiếp Matt skills hoặc theo dõi `main` tại runtime, harness sẽ khó review, khó tái tạo và dễ tạo một fork hành vi.

Promoted catalog upstream được liệt kê explicit trong `.claude-plugin/plugin.json`; các bucket misc, in-progress và deprecated không thuộc distribution mục tiêu. Pi có thể load skill từ package, vì vậy runtime không cần fetch upstream khi cài hoặc khi khởi động.

## Decision

### 1. Phân quyền sở hữu

- Matt skills **PHẢI** là nguồn sự thật cho workflow semantics, tên/mô tả skill, vocabulary, cross-skill graph, invocation class và artifact conventions.
- Pi **PHẢI** được dùng làm runtime cho session, TUI, native skill discovery, commands, tools và extensions.
- Harness **CHỈ NÊN** thêm compatibility mechanism, policy, diagnostics và deterministic adaptation mà Pi hoặc upstream không cung cấp.
- Harness **KHÔNG ĐƯỢC** thêm router hoặc lifecycle cạnh tranh với `ask-matt` và Matt flow.

### 2. Distribution model

Harness **PHẢI** được phân phối như một Pi package chứa sẵn:

- compiled runtime extension;
- generated promoted skills;
- generated catalog/compatibility metadata;
- exact provenance locks;
- license và NOTICE cần thiết.

Package install, postinstall và runtime startup **KHÔNG ĐƯỢC** fetch hoặc clone Matt upstream.

### 3. Immutable vendor snapshot

`vendor/mattpocock-skills/` **PHẢI** là snapshot của một exact upstream commit.

- Chỉ sync script được ghi vào `vendor/`.
- Không sửa typo, wording hoặc metadata trực tiếp trong `vendor/`.
- Snapshot phải giữ full promoted directories, sidecars/assets cần thiết, upstream `LICENSE`, `.claude-plugin/plugin.json` và `UPSTREAM.json`.
- CI phải phát hiện mọi hand edit hoặc hash drift.

### 4. Generated runtime bundle

Pi package **PHẢI** load `generated/skills/`, không load `vendor/` trực tiếp.

Mỗi generated skill phải:

1. copy toàn bộ promoted upstream directory;
2. giữ nguyên invocation classification;
3. chỉ thêm deterministic adapter block khi có incompatibility thực tế;
4. dùng marker ổn định:

```markdown
<!-- pi-matt-adapter:start -->
...
<!-- pi-matt-adapter:end -->
```

Native Pi discovery, `/skill:name` và custom `skill` bridge phải cùng quan sát một generated `SKILL.md`, tránh ba biến thể hành vi khác nhau.

### 5. Catalog authority

- `.claude-plugin/plugin.json` là **sync-time promoted-list authority**.
- Runtime **KHÔNG ĐƯỢC** phụ thuộc trực tiếp vào Claude plugin metadata.
- Sync phải sinh `generated/catalog.json` và lock chứa exact inventory, invocation class, paths, hashes và adapter IDs.
- Catalog phải được load một lần từ generated artifact; custom tools không scan filesystem ad hoc cho mỗi call.

### 6. Adapter policy

Thứ tự ưu tiên:

1. không patch nếu runtime capability đã đủ;
2. generic tool guideline;
3. per-skill preamble nhỏ;
4. deterministic textual patch có fixture/test;
5. mark unsupported/degraded nếu cần rewrite sâu;
6. contribute upstream nếu thay đổi harness-neutral.

Adapter **KHÔNG ĐƯỢC** đổi core philosophy hoặc invocation class để làm implementation dễ hơn.

### 7. Dependency direction

```text
runtime extensions
  -> generated catalog / adapter metadata

generated skills
  -> vendor snapshot + adapter rules

vendor snapshot
  -> exact upstream commit
```

Không được có reverse dependency từ vendor vào harness code, và runtime không được mutate vendor/generated artifacts.

### 8. License và branding

Distribution phải giữ upstream MIT notice và ghi rõ đây là community adapter không chính thức. Nếu copy substantial source hoặc patch từ project khác, NOTICE phải ghi exact source/version/commit và license.

## Consequences

### Positive

- Build và release có thể tái tạo byte-identical.
- Upstream diff trở nên reviewable.
- Native skill loading và custom bridge dùng cùng nội dung.
- Có thể thêm Pi-specific adaptation mà không fork upstream bằng tay.

### Costs

- Cần sync/generation scripts và hash validation.
- Mỗi upstream update phải qua impact review và regeneration.
- Generated artifacts phải được ship và kiểm tra trong tarball.

## Rejected alternatives

- **Cài trực tiếp qua skills.sh:** thiếu managed provenance và compatibility runtime.
- **Fork Matt repo:** tạo long-lived divergence và merge burden.
- **Sửa trực tiếp `vendor/`:** không deterministic, khó audit.
- **Load vendor rồi patch chỉ trong custom tool:** native `read` và `/skill:name` sẽ bỏ qua adapter.
- **Fetch latest upstream trong postinstall:** không reproducible và mở thêm supply-chain/network surface.

## Verification gates

- Promoted count và paths khớp manifest/lock.
- Chỉ promoted catalog được ship.
- Vendor hashes khớp lock.
- Regeneration tạo output byte-identical.
- Adapter markers không duplicate; frontmatter vẫn parse được.
- Relative links/assets/scripts tồn tại.
- `npm pack` chứa generated bundle và không chứa unexpected source/runtime files.
- Clean install không thực hiện upstream fetch.
- Upstream license/NOTICE được preserve.

## Related decisions

- [ADR-0002](0002-invocation-bridge-and-boundary.md)
- [ADR-0006](0006-upstream-sync-and-release.md)
- [ADR-0007](0007-capability-provider-seams.md)
