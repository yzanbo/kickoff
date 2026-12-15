import assert from "node:assert/strict";
import { test } from "vitest";
import { findSecretSpans, SECRET_MASK } from "@shared/aiConfig/secrets";
import { buildSnapshotDiffLines, hiddenSpansForCursor, quoteMaskedLines } from "./secretMaskModel";

test("hiddenSpansForCursor: 👁 は全表示、⌘F の移動は伏せたまま、通常カーソルはそのスパンだけ見せる", () => {
  const json = '{"apiKey": "secret-1", "token": "secret-2"}';
  const spans = findSecretSpans(json, "json");
  assert.equal(spans.length, 2);

  // 👁 ON なら伏せ対象なし
  assert.deepEqual(hiddenSpansForCursor(spans, null, true, false), []);
  // ⌘F の検索でカーソルが 1 つ目の秘密に入っても伏せたまま
  assert.equal(hiddenSpansForCursor(spans, spans[0]!.start + 2, false, true).length, 2);
  // 通常のクリック/矢印移動で 1 つ目の秘密に入ったら、1 つ目だけ外れて 2 つ目は伏せたまま
  const hidden = hiddenSpansForCursor(spans, spans[0]!.start + 2, false, false);
  assert.equal(hidden.length, 1);
  assert.equal(hidden[0]!.start, spans[1]!.start);
});

test("quoteMaskedLines: maskSecrets=true のとき AI 引用だけ伏せ字にし、false のときは元のまま", () => {
  const json = '{\n  "apiKey": "my-real-key",\n  "model": "opus"\n}';
  const masked = quoteMaskedLines(json, "json", 2, 3, true);
  assert.ok(masked.includes(SECRET_MASK));
  assert.ok(!masked.includes("my-real-key"));
  const plain = quoteMaskedLines(json, "json", 2, 3, false);
  assert.ok(plain.includes("my-real-key"));
});

test("buildSnapshotDiffLines: 秘密の値が変わった行を del/add で示しつつ伏せ字で描く（revealed で本物を表示）", () => {
  const oldJson = '{\n  "apiKey": "old-secret",\n  "model": "sonnet"\n}';
  const newJson = '{\n  "apiKey": "new-secret",\n  "model": "sonnet"\n}';
  const masked = buildSnapshotDiffLines(oldJson, newJson, "json", true, false);
  const delLine = masked.find((l) => l.type === "del");
  const addLine = masked.find((l) => l.type === "add");
  assert.ok(delLine && addLine, "秘密の値が変わった行は差分に出る");
  assert.ok(delLine.text.includes(SECRET_MASK) && !delLine.text.includes("old-secret"));
  assert.ok(addLine.text.includes(SECRET_MASK) && !addLine.text.includes("new-secret"));

  const shown = buildSnapshotDiffLines(oldJson, newJson, "json", true, true);
  assert.ok(shown.some((l) => l.type === "add" && l.text.includes("new-secret")));
});

test("buildSnapshotDiffLines: 削除済みユーザー設定の履歴は秘密を伏せ、プロジェクト設定はそのまま見せる", () => {
  const userJson = '{\n  "apiKey": "user-deleted-key",\n  "env": {\n    "TOKEN": "user-env-secret"\n  }\n}';
  const maskedUser = buildSnapshotDiffLines(userJson, "", "json", true, false);
  assert.ok(maskedUser.some((l) => l.type === "del" && l.text.includes(SECRET_MASK)));
  assert.ok(!maskedUser.some((l) => l.text.includes("user-deleted-key")));
  assert.ok(!maskedUser.some((l) => l.text.includes("user-env-secret")));

  const userToml = 'api_key = "toml-deleted-secret"\n[mcp_servers.a.env]\nFOO = "bar-secret"\n';
  const maskedToml = buildSnapshotDiffLines(userToml, "", "toml", true, false);
  assert.ok(!maskedToml.some((l) => l.text.includes("toml-deleted-secret")));
  assert.ok(!maskedToml.some((l) => l.text.includes("bar-secret")));

  const plainProject = buildSnapshotDiffLines(userJson, "", "json", false, false);
  assert.ok(plainProject.some((l) => l.text.includes("user-deleted-key")));
});
