import assert from "node:assert/strict";
import { test } from "vitest";
import type { OpenTarget } from "@/foundation/ui/navigation/open";
import type { NewChatPlace } from "@/features/chat/ui/screen/chatHost";
import { startChatAt } from "./NewChatItem";

const PLACES: NewChatPlace[] = [{ projectId: 3 }, { projectId: 3, group: 5 }, { projectId: 3, worktree: "/tmp/wt" }, { projectId: 3, group: 5, worktree: "/tmp/wt" }];

test("startChatAt: メニューに見せたプロジェクト・グループ・作業場所で開く（バッジと違う場所で始めない）", () => {
  for (const place of PLACES) {
    const opened: OpenTarget[] = [];
    startChatAt(place, (target) => opened.push(target) > 0);
    assert.deepEqual(opened, [{ kind: "newChat", projectId: 3, groupId: place.group, worktree: place.worktree }]);
  }
});

test("startChatAt: 開き方（onNewChat）があれば、同じ場所を渡してそれだけに任せる（右クリックしたペインに開く）", () => {
  for (const place of PLACES) {
    const given: NewChatPlace[] = [];
    startChatAt(
      place,
      () => assert.fail("いつもの開き方では開かない"),
      (p) => given.push(p),
    );
    assert.deepEqual(given, [place]);
  }
});
