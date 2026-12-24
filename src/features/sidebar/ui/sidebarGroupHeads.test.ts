import assert from "node:assert/strict";
import type { ReactElement } from "react";
import { test } from "vitest";
import { EMPTY_STATE_COUNTS } from "@shared/chat/stateCounts";
import { makeGroup } from "@shared/groups/testing";
import { pageBucketView } from "./bucketViewModel";
import { groupHeads, type GroupHeadsInput } from "./sidebarGroupHeads";

const GROUP = makeGroup(3, { name: "調べもの" });
const BUCKET = { key: "p1/g3", kind: "group" as const, label: GROUP.name, group: GROUP, chats: [], drafts: [], counts: EMPTY_STATE_COUNTS };
const VIEW = pageBucketView(BUCKET, null, { mainKey: "p1", showGroups: true, ungroupedHead: false, guides: { open: null, closed: null }, draftCounts: new Map() });

interface NameButton {
  onClick(e: { detail: number }): void;
  onDoubleClick(): void;
}

/** グループの見出しの名前。press は detail 回目のクリック（押すたびに、いまの開閉で描き直した見出しを押す） */
function groupName(open: boolean) {
  const state = { open, renames: 0 };
  // グループの見出しが読むのは sectionProps だけ
  const sections: Pick<GroupHeadsInput["sections"], "sectionProps"> = {
    sectionProps: () => ({ menu: { openFor: () => {}, button: () => null }, renaming: false, onRenameStart: () => state.renames++, onRename: () => {}, onRenameEnd: () => {}, dropProps: {} }),
  };
  const heads = groupHeads({ projectId: 1, sections: sections as GroupHeadsInput["sections"], hueOf: () => null, count: () => 0, closedCounts: () => null, seen: () => null, headMenu: () => () => {}, main: {} });
  const button = () => (heads.group!(BUCKET, { open: state.open, toggle: () => (state.open = !state.open), view: VIEW }).head?.name as ReactElement<NameButton>).props;
  return { state, press: (detail: number) => button().onClick({ detail }), doubleClick: () => button().onDoubleClick() };
}

test("グループの名前: 押すとすぐ開閉し、ダブルクリック（名前の変更）では開閉が元のまま", () => {
  for (const open of [true, false]) {
    const name = groupName(open);
    name.press(1);
    assert.equal(name.state.open, !open);
    name.press(2);
    name.doubleClick();
    assert.deepEqual(name.state, { open, renames: 1 });
  }
});

test("グループの名前: 続けて 3 回押しても開閉は元のまま。キーで押すと（回数は 0）押すたびに開閉する", () => {
  const triple = groupName(true);
  [1, 2, 3].forEach(triple.press);
  assert.equal(triple.state.open, true);
  const byKey = groupName(true);
  byKey.press(0);
  assert.equal(byKey.state.open, false);
  byKey.press(0);
  assert.equal(byKey.state.open, true);
});
