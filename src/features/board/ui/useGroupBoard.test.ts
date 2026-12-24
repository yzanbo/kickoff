import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { test, vi } from "vitest";
import { settle } from "@shared/foundation/testing/async";
import { makeGroup } from "@shared/groups/testing";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { DropReceiverScope } from "@/features/chatList/ui";
import { useGroupBoard } from "./useGroupBoard";

const GROUP = makeGroup(3, { project_id: 1, name: "調べもの" });

/** hook を 1 回描いて受ける（落とし先は、受け手の中の部品でだけ作れる） */
function groupBoard() {
  let board!: ReturnType<typeof useGroupBoard>;
  function Probe() {
    board = useGroupBoard({ projectId: 1, groups: [GROUP], ungroupedAt: 0, newChat: { projectId: 1 } });
    return null;
  }
  renderToString(createElement(DropReceiverScope, { value: "board" }, createElement(Probe)));
  return board;
}

test("useGroupBoard: グループの列の操作の失敗は、列の中に残る文でなく、お知らせで知らせる", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ error: "断る" }, { status: 409 })));
  const asked = answerConfirm(null);
  groupBoard().actions.rename(GROUP, "新しい名前");
  await settle();
  assert.deepEqual(
    asked.map((a) => [a.title, a.message]),
    [["チャットのグループの名前を変更できませんでした", "断る"]],
  );
});
