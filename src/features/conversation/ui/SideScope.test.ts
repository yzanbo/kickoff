import assert from "node:assert/strict";
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { test, vi } from "vitest";
import { useMainChat, useViewingChat } from "@/features/chat/ui";
import { pickedInCode } from "@/features/attachments/ui";
import { TOOL_PANEL_SCOPE_SELECTOR } from "@/features/projects/ui";
import { registerCodeSelection } from "@/foundation/ui/code/codeSelection";
import { SideSelectionAttach } from "./messages/SelectionAttach";
import { ToolPanelChatScope, toolPanelScopeContainer } from "./SideScope";

function Probe() {
  return `${useMainChat()}:${useViewingChat()}`;
}

test("ToolPanelChatScope: 真ん中がチャットのときだけ値を入れ、ボード等（null）でも同じ Provider の枠を保つ", () => {
  assert.equal(renderToString(createElement(ToolPanelChatScope, { viewingChatId: 42, children: createElement(Probe) })), "42:42");
  assert.equal(renderToString(createElement(ToolPanelChatScope, { viewingChatId: null, children: createElement(Probe) })), "null:null");

  const marker = createElement("div", { id: "tool-panel-marker" });
  const whenChat = ToolPanelChatScope({ viewingChatId: 42, open: true, children: marker });
  const whenClosed = ToolPanelChatScope({ viewingChatId: 42, open: false, children: marker });
  const whenNull = ToolPanelChatScope({ viewingChatId: null, open: true, children: marker });
  assert.ok(isValidElement<{ value: number | null; children: ReactNode }>(whenChat));
  assert.ok(isValidElement<{ value: number | null; children: ReactNode }>(whenClosed));
  assert.ok(isValidElement<{ value: number | null; children: ReactNode }>(whenNull));
  // 外側の Provider（MainChatContext → ViewingChatContext）は viewingChatId が null や open: false でも同じ型のまま
  assert.equal(whenChat.type, whenNull.type);
  assert.equal(whenChat.type, whenClosed.type);
  const innerChat = whenChat.props.children;
  const innerClosed = whenClosed.props.children;
  const innerNull = whenNull.props.children;
  assert.ok(isValidElement<{ value: number | null; children: [ReactNode, ReactNode] }>(innerChat));
  assert.ok(isValidElement<{ value: number | null; children: [ReactNode, ReactNode] }>(innerClosed));
  assert.ok(isValidElement<{ value: number | null; children: [ReactNode, ReactNode] }>(innerNull));
  assert.equal(innerChat.type, innerNull.type);
  assert.equal(innerChat.type, innerClosed.type);
  assert.equal(innerChat.props.children[0], marker);
  assert.equal(innerClosed.props.children[0], marker);
  assert.equal(innerNull.props.children[0], marker);
  // 選んだときの浮かぶボタン（SideSelectionAttach）はチャットを見ていてパネルが開いているときだけ描く
  assert.equal(innerNull.props.children[1], false);
  assert.equal(innerClosed.props.children[1], false);
  const attach = innerChat.props.children[1];
  assert.ok(isValidElement<{ mainChatId: number; container: () => Element | null; excludeNoteChat?: boolean }>(attach));
  assert.equal(attach.type, SideSelectionAttach);
  assert.equal(attach.props.mainChatId, 42);
  assert.equal(attach.props.container, toolPanelScopeContainer);
  assert.equal(attach.props.excludeNoteChat, true);
});

test("toolPanelScopeContainer: 範囲は開いているツールパネルの枠だけで、外のコードを選んでも拾わない", () => {
  assert.equal(TOOL_PANEL_SCOPE_SELECTOR, "[data-tool-panel-scope]:not([inert])");
  const inside = { dataset: { quotePath: "inside.ts" } } as unknown as HTMLElement;
  const outside = { dataset: { quotePath: "outside.ts" } } as unknown as HTMLElement;
  const scopeEl = { contains: (node: Node | null) => node === inside } as unknown as Element;
  const offInside = registerCodeSelection(inside, () => ({ from: 1, to: 1, text: "a", code: "a", rect: { left: 0, top: 0, width: 10 } }));
  const offOutside = registerCodeSelection(outside, () => ({ from: 1, to: 1, text: "b", code: "b", rect: { left: 0, top: 0, width: 10 } }));
  try {
    let focused: HTMLElement = outside;
    const makeActive = (section: HTMLElement) => ({ closest: (sel: string) => (sel === "[data-quote-path]" ? section : null) });
    vi.stubGlobal("window", { getSelection: () => null });
    vi.stubGlobal("document", {
      querySelector: (sel: string) => (sel === TOOL_PANEL_SCOPE_SELECTOR ? scopeEl : null),
      get activeElement() {
        return makeActive(focused);
      },
    });
    const root = toolPanelScopeContainer();
    assert.equal(root, scopeEl);
    assert.equal(pickedInCode(root), undefined);
    focused = inside;
    assert.match(pickedInCode(root)?.quote ?? "", /inside\.ts/);
  } finally {
    offInside();
    offOutside();
  }
});
