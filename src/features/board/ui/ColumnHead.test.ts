import assert from "node:assert/strict";
import { createElement, type ComponentProps, type HTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { test } from "vitest";
import { elementsOf } from "@/foundation/ui/testing/elements";
import { BulkSeenItem } from "@/features/chat/ui";
import { ColumnHead } from "./ColumnHead";
import { StateColumn } from "./StateColumn";
import { boardModelOf } from "./testing";

/** 見出しを右クリックし、メニューの「◯ 件を既読にする」が受けるチャットの ID を返す（何も出なければ null） */
function rightClick(props: ComponentProps<typeof ColumnHead>): number[] | null {
  let drawn: ReactNode;
  let pressed = false;
  const event = { clientX: 0, clientY: 0, preventDefault: () => {} } as MouseEvent<HTMLElement>;
  function Probe() {
    drawn = ColumnHead(props);
    const [header] = elementsOf<HTMLAttributes<HTMLElement>>(drawn, "header");
    // 描いている途中の state の変更なので、その場で描き直される
    if (!pressed) header.props.onContextMenu?.(event);
    pressed = true;
    return null;
  }
  renderToString(createElement(Probe));
  const [item] = elementsOf(drawn, BulkSeenItem);
  return item ? item.props.chats.map((c) => c.id) : null;
}

/** 状態の列（リストならまとまり）の見出しごとの、右クリックで既読にするチャット */
function columnTargets(view: "board" | "list") {
  const model = boardModelOf("project", { view, lanes: "none", columns: "state" });
  assert.ok(model.kind === "kanban" && (model.whole?.kind === "columns" || model.whole?.kind === "list"));
  return model.whole.columns.map((column) => {
    const [head] = elementsOf(StateColumn({ column, foldPlace: "test", render: () => null, list: view === "list" }), ColumnHead);
    return [column.bucket.key, rightClick(head.props)];
  });
}

test("状態の列の見出しの右クリック: 列に並ぶチャット（アーカイブ済みを出していればそれも）をまとめて既読にする", () => {
  assert.deepEqual(columnTargets("board"), [
    ["p1/status:running", [1]],
    ["p1/status:needs_input", [3]],
    ["p1/status:unread", [7, 4]],
    ["p1/status:read", [5, 11, 6, 2]],
    ["p1/status:failed", [8]],
  ]);
});

test("リストのまとまりの見出しの右クリック: アーカイブ済みは、いちばん下の別のまとまりに並ぶので入れない", () => {
  assert.deepEqual(columnTargets("list").find(([key]) => key === "p1/status:read"), ["p1/status:read", [5]]);
});

test("下書きの列の見出し: 既読にするものがないので、右クリックで何も出さない", () => {
  assert.equal(rightClick({ chip: null }), null);
});
