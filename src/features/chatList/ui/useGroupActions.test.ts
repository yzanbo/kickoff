import assert from "node:assert/strict";
import { createElement, type MouseEvent } from "react";
import { renderToString } from "react-dom/server";
import { test, vi } from "vitest";
import { settle } from "@shared/foundation/testing/async";
import { makeGroup } from "@shared/groups/testing";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { elementsOf } from "@/foundation/ui/testing/elements";
import { NewChatItem } from "@/features/chat/ui";
import { useGroupActions } from "./useGroupActions";

const GROUP = makeGroup(3, { project_id: 7, name: "調べもの" });

/** コアに頼んだ変更（通信だけを差し替え、どれも断る） */
function record(): string[] {
  const sent: string[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push([init.method, url, init.body].filter(Boolean).join(" "));
    return Promise.resolve(Response.json({ error: "断る" }, { status: 409 }));
  });
  return sent;
}

/** hook を 1 回描いて受ける。メニューは GROUP の見出しの右クリックで開いた形（描いている途中の state の変更なので、その場で描き直される） */
function groupActions(options?: Parameters<typeof useGroupActions>[0]) {
  let actions!: ReturnType<typeof useGroupActions>;
  const event = { clientX: 0, clientY: 0, preventDefault: () => {}, stopPropagation: () => {} } as MouseEvent;
  function Probe() {
    actions = useGroupActions(options);
    if (!actions.menu.menu) actions.menu.openFor(GROUP, event);
    return null;
  }
  renderToString(createElement(Probe));
  return actions;
}

/** メニューの「新しいチャット」が始める所 */
const newChatPlaces = (options?: Parameters<typeof useGroupActions>[0]) => elementsOf(groupActions(options).menu.menu, NewChatItem).map((item) => item.props.place);

test("useGroupActions: 名前の変更の失敗は、お知らせで知らせる", async () => {
  const sent = record();
  const asked = answerConfirm(null);
  groupActions().rename(GROUP, "新しい名前");
  await settle();
  assert.deepEqual(sent, ['PATCH /api/groups/3 {"name":"新しい名前"}']);
  assert.deepEqual(asked.map((a) => a.title), ["チャットのグループの名前を変更できませんでした"]);
});

test("useGroupActions: メニューの「グループを削除」は、確かめでやめたら消さず、失敗はお知らせで知らせる", async () => {
  const sent = record();
  const [remove] = elementsOf(groupActions().menu.menu, MenuItem).filter((item) => item.props.danger);
  const press = remove.props.onSelect;
  const stopped = answerConfirm(null);
  press();
  await settle();
  assert.equal(stopped.length, 1);
  assert.deepEqual(sent, []);
  const asked = answerConfirm(false);
  press();
  await settle();
  assert.deepEqual(sent, ["DELETE /api/groups/3"]);
  assert.deepEqual(asked.map((a) => a.title), ["チャットのグループ「調べもの」を削除しますか？", "チャットのグループを削除できませんでした"]);
});

test("useGroupActions: メニューの「新しいチャット」は、そのグループで始める（プロジェクトはグループのもの）", () => {
  assert.deepEqual(newChatPlaces(), [{ projectId: 7, group: 3 }]);
});

test("useGroupActions: 始める所（ボードのレーンの作業場所・タスク）を渡せば、そのグループとその所で始める。null（始められない所）なら項目を出さない", () => {
  assert.deepEqual(newChatPlaces({ newChat: { projectId: 7, worktree: "/wt/a" } }), [{ projectId: 7, worktree: "/wt/a", group: 3 }]);
  const task = { number: 126, name: "一覧の直し" };
  assert.deepEqual(newChatPlaces({ newChat: { projectId: 7, task } }), [{ projectId: 7, task, group: 3 }]);
  assert.deepEqual(newChatPlaces({ newChat: null }), []);
});
