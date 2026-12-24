import assert from "node:assert/strict";
import { createElement, isValidElement, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { test } from "vitest";
import type { ChatGroup } from "@shared/groups/types";
import { makeGroup } from "@shared/groups/testing";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { openTargets, type OpenTarget, type OpenTargetHandler } from "@/foundation/ui/navigation/open";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { elementsOf } from "@/foundation/ui/testing/elements";
import { NewChatItem, type NewChatPlace } from "@/features/chat/ui";
import { DropReceiverScope } from "@/features/chatList/ui";
import { GroupColumnHead } from "./GroupColumnHead";
import { useGroupBoard } from "./useGroupBoard";

const GROUP = makeGroup(3, { project_id: 1, name: "調べもの" });
const TASK = { number: 126, name: "一覧の直し" };

type HeadProps = { onContextMenu(e: MouseEvent): void; children: ReactNode };

/** グループの列の見出しを右クリックした形で描き、見出しとメニューの木を返す（描いている途中の state の変更なので、その場で描き直される） */
function drawHead(group: ChatGroup | null, newChat: NewChatPlace | null) {
  let drawn: ReactNode;
  let pressed = false;
  const event = { clientX: 0, clientY: 0, preventDefault: () => {}, stopPropagation: () => {} } as MouseEvent;
  function Probe() {
    const board = useGroupBoard({ projectId: 1, groups: [GROUP], ungroupedAt: 0, newChat });
    const head = GroupColumnHead({ group, count: 0, chats: [], board });
    // No Chat Group の見出しは別の部品なので、呼んで中身を出す
    const Inner = head.type as ((props: ComponentProps<typeof GroupColumnHead>) => ReactNode) | string;
    const header = typeof Inner === "string" ? head : Inner(head.props as ComponentProps<typeof GroupColumnHead>);
    assert.ok(isValidElement<HeadProps>(header));
    if (!pressed) header.props.onContextMenu(event);
    pressed = true;
    drawn = [header, board.actions.menu.menu];
    return null;
  }
  renderToString(createElement(DropReceiverScope, { value: "board" }, createElement(Probe)));
  return drawn;
}

/** 鉛筆を押して開いた新しいチャットの行き先（鉛筆を出さなければ空） */
function pressPencil(head: ReactNode): OpenTarget[] {
  const opened: OpenTarget[] = [];
  const handler: OpenTargetHandler<"newChat"> = { kind: "newChat", open: (target) => opened.push(target) > 0 };
  useTestContributions([openTargets.item(handler)]);
  const pencils = elementsOf(head, IconButton).filter((b) => b.props.label.includes("新しいチャット"));
  for (const pencil of pencils) pencil.props.onClick?.({} as Parameters<NonNullable<typeof pencil.props.onClick>>[0]);
  return opened;
}

const menuPlaces = (head: ReactNode) => elementsOf(head, NewChatItem).map((item) => item.props.place);

test("グループの列の見出し: 鉛筆もメニューの「新しいチャット」も、レーンの作業場所・タスクとそのグループで始める", () => {
  const places: NewChatPlace[] = [{ projectId: 1 }, { projectId: 1, worktree: "/wt/a" }, { projectId: 1, task: TASK }];
  for (const place of places) {
    const { projectId, worktree, task } = place;
    for (const group of [GROUP, null]) {
      const head = drawHead(group, place);
      assert.deepEqual(pressPencil(head), [{ kind: "newChat", projectId, groupId: group?.id, worktree, task }]);
      assert.deepEqual(menuPlaces(head), [group ? { ...place, group: group.id } : place]);
    }
  }
});

test("グループの列の見出し: 始められない所（フォルダの見つからない作業場所のレーン）では、鉛筆も「新しいチャット」も出さない", () => {
  for (const group of [GROUP, null]) {
    const head = drawHead(group, null);
    assert.deepEqual([pressPencil(head), menuPlaces(head)], [[], []]);
  }
});
