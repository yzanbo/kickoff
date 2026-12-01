import assert from "node:assert/strict";
import { test } from "vitest";
import { singlePane } from "@/features/panel/ui";
import { focusedNote, movedNoteTab, noteTabOf, shownNotePath, trashedNoteTab } from "./notePanel";

const tab = (chatId: number | null, projectId: number, path: string, area: "notes" | "ai_hidden" = "notes") => noteTabOf({ chatId, projectId, area, path });

test("名前を変えた・ゴミ箱に入れたノートのタブは、チャットの右の欄のもの（チャット付き）も付け替える・閉じる。ほかのプロジェクト・ほかのノートは触らない", () => {
  const inSide = tab(5, 1, "設計/DB.md");
  const inNotes = tab(null, 1, "設計/DB.md");
  const other = tab(5, 2, "設計/DB.md");
  const moved = movedNoteTab({ projectId: 1, area: "notes", from: "設計", to: "設計ノート" });
  assert.deepEqual(moved(inSide), tab(5, 1, "設計ノート/DB.md"));
  assert.deepEqual(moved(inNotes), tab(null, 1, "設計ノート/DB.md"));
  assert.equal(moved(other), other);
  const trashed = trashedNoteTab(1, "notes", "設計/DB.md");
  assert.equal(trashed(inSide), null);
  assert.equal(trashed(other), other);
  assert.equal(trashed(tab(5, 1, "設計2.md"))?.path, "設計2.md");
});

test("欄の間で動かしたノートのタブは、行き先のプロジェクトのタブに置き換える（キーも変わる）", () => {
  const t = tab(5, 1, "設計/DB.md");
  const moved = movedNoteTab({ projectId: 1, area: "notes", from: "設計", to: "受け取り/設計", toProjectId: 9 })(t);
  assert.deepEqual(moved, tab(5, 9, "受け取り/設計/DB.md"));
  assert.notEqual(moved.key, t.key);
  // 行き先のプロジェクトにもとからある同じパスのタブは触らない
  const there = tab(null, 9, "設計/DB.md");
  assert.equal(movedNoteTab({ projectId: 1, area: "notes", from: "設計", to: "受け取り/設計", toProjectId: 9 })(there), there);
});

test("AI に見せないノートのタブは、同じパスのふつうのノートと別のタブで、付け替え・閉じるも置き場ごと", () => {
  const hidden = tab(null, 1, "設計/DB.md", "ai_hidden");
  const plain = tab(null, 1, "設計/DB.md");
  assert.notEqual(hidden.key, plain.key);
  // ふつうのノートのタブには置き場を入れない（前からの覚えと同じ形）
  assert.equal("area" in plain, false);
  assert.equal(trashedNoteTab(1, "ai_hidden", "設計")(plain), plain);
  assert.equal(trashedNoteTab(1, "ai_hidden", "設計")(hidden), null);
  assert.equal(movedNoteTab({ projectId: 1, area: "notes", from: "設計", to: "x" })(hidden), hidden);
  // 置き場をまたいで動かしたら、行き先の置き場のタブに置き換える
  assert.deepEqual(movedNoteTab({ projectId: 1, area: "notes", from: "設計", to: "控え/設計", toArea: "ai_hidden" })(plain), tab(null, 1, "控え/設計/DB.md", "ai_hidden"));
  const shown = focusedNote({ tabs: [hidden], layout: singlePane([hidden.key], hidden.key) });
  assert.deepEqual(shown, { projectId: 1, area: "ai_hidden", path: "設計/DB.md" });
  // 欄の選んでいる行は、プロジェクトと置き場がどちらも同じ欄だけ
  assert.equal(shownNotePath(shown, 1, "ai_hidden"), "設計/DB.md");
  assert.equal(shownNotePath(shown, 1, "notes"), "");
  assert.equal(shownNotePath(null, 1, "ai_hidden"), "");
});
