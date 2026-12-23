import assert from "node:assert/strict";
import { Children, createElement, isValidElement, type MouseEvent, type ReactElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { test, vi } from "vitest";
import { settle } from "@shared/foundation/testing/async";
import { makeGroup } from "@shared/groups/testing";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { NewChatItem } from "@/features/chat/ui";
import { useGroupActions } from "./useGroupActions";

const GROUP = makeGroup(3, { project_id: 7, name: "調べもの" });

/** コアに頼んだ変更と、失敗の出し方 run に渡った題（通信だけを差し替え、どれも断る） */
function record() {
  const sent: string[] = [];
  const failures: string[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push([init.method, url, init.body].filter(Boolean).join(" "));
    return Promise.resolve(Response.json({ error: "断る" }, { status: 409 }));
  });
  const run = (action: () => Promise<unknown>, failed: string) => void action().catch(() => failures.push(failed));
  return { sent, failures, run };
}

/** hook を 1 回描いて受ける。メニューは GROUP の見出しの右クリックで開いた形（描いている途中の state の変更なので、その場で描き直される） */
function groupActions(run: ReturnType<typeof record>["run"]) {
  let actions!: ReturnType<typeof useGroupActions>;
  const event = { clientX: 0, clientY: 0, preventDefault: () => {}, stopPropagation: () => {} } as MouseEvent;
  function Probe() {
    actions = useGroupActions({ run });
    if (!actions.menu.menu) actions.menu.openFor(GROUP, event);
    return null;
  }
  renderToString(createElement(Probe));
  return actions;
}

/** メニューの中の、type の部品 */
const itemsOf = (node: ReactNode, type: unknown): ReactElement<Record<string, unknown>>[] =>
  Children.toArray(node).flatMap((child) => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return [];
    return child.type === type ? [child as ReactElement<Record<string, unknown>>] : itemsOf(child.props.children, type);
  });

test("useGroupActions: 名前の変更の失敗は、渡した出し方（run）に任せる", async () => {
  const { sent, failures, run } = record();
  const asked = answerConfirm(null);
  groupActions(run).rename(GROUP, "新しい名前");
  await settle();
  assert.deepEqual(sent, ['PATCH /api/groups/3 {"name":"新しい名前"}']);
  assert.deepEqual(failures, ["チャットのグループの名前を変更できませんでした"]);
  assert.deepEqual(asked, []);
});

test("useGroupActions: メニューの「グループを削除」は、確かめでやめたら消さず、失敗は渡した出し方（run）に任せる", async () => {
  const { sent, failures, run } = record();
  const [remove] = itemsOf(groupActions(run).menu.menu, MenuItem).filter((item) => item.props.danger);
  const press = remove.props.onSelect as () => void;
  const stopped = answerConfirm(null);
  press();
  await settle();
  assert.equal(stopped.length, 1);
  assert.deepEqual(sent, []);
  const asked = answerConfirm(false);
  press();
  await settle();
  assert.deepEqual(sent, ["DELETE /api/groups/3"]);
  assert.deepEqual(failures, ["チャットのグループを削除できませんでした"]);
  assert.equal(asked.length, 1);
});

test("useGroupActions: メニューの「新しいチャット」は、そのグループで始める（プロジェクトはグループのもの）", () => {
  const items = itemsOf(groupActions(record().run).menu.menu, NewChatItem);
  assert.deepEqual(
    items.map((item) => item.props.place),
    [{ projectId: 7, group: 3 }],
  );
});
