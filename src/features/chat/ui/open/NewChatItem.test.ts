import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { test } from "vitest";
import type { OpenTarget } from "@/foundation/ui/navigation/open";
import type { NewChatPlace } from "@/features/chat/ui/screen/chatHost";
import { NewChatPlaceBadges, startChatAt } from "./NewChatItem";

const TASK = { number: 126, name: "一覧の直し" };
const PLACES: NewChatPlace[] = [
  { projectId: 3 },
  { projectId: 3, group: 5 },
  { projectId: 3, worktree: "/tmp/wt" },
  { projectId: 3, group: 5, worktree: "/tmp/wt" },
  { projectId: 3, group: 5, task: TASK },
];

test("startChatAt: メニューに見せたプロジェクト・グループ・作業場所・タスクで開く（バッジと違う場所で始めない）", () => {
  for (const place of PLACES) {
    const opened: OpenTarget[] = [];
    startChatAt(place, (target) => opened.push(target) > 0);
    assert.deepEqual(opened, [{ kind: "newChat", projectId: 3, groupId: place.group, worktree: place.worktree, task: place.task }]);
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

test("始める先のバッジ: グループと作業場所の前に、つなぐタスクの番号を添える（タスクにつながないなら出さない）", () => {
  const badges = (task: NewChatPlace["task"]) => {
    const place = { task, groupName: "調べもの", groupHue: 200, where: "本体", workplaceHue: 0, whereText: "本体（main）" };
    return [...renderToString(createElement(NewChatPlaceBadges, { place })).matchAll(/>([^<>]+)</g)].map(([, text]) => text);
  };
  assert.deepEqual(badges(TASK), ["0126", "調べもの", "本体"]);
  assert.deepEqual(badges(undefined), ["調べもの", "本体"]);
});
