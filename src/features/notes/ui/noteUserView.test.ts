import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { registerNoteSelection } from "@/features/userView/ui";
import { notePopoutUserView, noteTabUserView } from "./noteUserView";

test("get_user_view のノートの説明: AI に見せないノートは開いていることだけ（名前・選んでいる文を持たない）。ふつうのノートはパスと選んでいる文", () => {
  onTestFinished(registerNoteSelection(1, "秘密/鍵.md", () => "選んだ文"));
  const hiddenTab = noteTabUserView.describe({ key: "note:x", kind: "note", chatId: null, projectId: 1, area: "ai_hidden", path: "秘密/鍵.md" });
  assert.deepEqual(hiddenTab, { kind: "ai_hidden_note", project_id: 1 });
  const hiddenPopout = notePopoutUserView.describe({ kind: "note", projectId: 1, area: "ai_hidden", path: "秘密/鍵.md" });
  assert.deepEqual(hiddenPopout, { kind: "ai_hidden_note", project_id: 1 });
  assert.doesNotMatch(JSON.stringify([hiddenTab, hiddenPopout]), /鍵|選んだ文/);
  assert.deepEqual(noteTabUserView.describe({ key: "note:y", kind: "note", chatId: null, projectId: 1, path: "秘密/鍵.md" }), {
    kind: "note",
    path: "秘密/鍵.md",
    selected_text: "選んだ文",
    project_id: 1,
  });
  // URL の area が置き場でなければふつうのノート
  assert.equal(notePopoutUserView.describe({ kind: "note", projectId: 1, area: "x", path: "a.md" }).kind, "note");
});
