import assert from "node:assert/strict";
import { createElement, type ComponentProps, type MouseEvent } from "react";
import { test, vi } from "vitest";
import { RouteContext } from "@/foundation/ui/navigation/router";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { keyPress, renderSteps } from "@/foundation/ui/testing/renderSteps";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { useChatPanelTestStore } from "@/features/chatPanel/ui/testing";
import { newChatTab, panelStateOf, restorePanelTabs } from "@/features/panel/ui";
import { DraftRow } from "./DraftRows";

installMemoryStorage();

const PANEL = "kanban:1";
const draft: PlacedDraft = { key: "new-1", projectId: 1, text: "", panel: PANEL, showing: false, pinned: false };

/** 閉じたパネルにある下書きの行を描いて press をしたあとの、名前の欄に替わったかと、パネルに開いたか */
function after(press: (row: ComponentProps<"button">) => void) {
  // 欄は画面に出ていることにする（出ていなければ、開くときにその画面へ移る）
  useChatPanelTestStore().mount(PANEL);
  vi.stubGlobal("location", { hash: "#/projects/1/board" });
  restorePanelTabs(PANEL, [newChatTab(draft.key)]);
  const html = renderSteps(
    () => DraftRow({ draft }),
    [(find) => press(find("button"))],
    (row) => createElement(RouteContext.Provider, { value: { name: "project", id: 1, tab: "board" } }, row),
  );
  return { renaming: /<input/.test(html), opened: panelStateOf(PANEL).open };
}
const mouse = () => ({ target: { closest: () => null }, preventDefault: () => {} }) as unknown as MouseEvent<HTMLButtonElement>;

test("下書きの行: Enter とダブルクリックで、チャットの行と同じく名前を変え始める（開かない）", () => {
  assert.deepEqual(after((row) => row.onKeyDown?.(keyPress("Enter"))), { renaming: true, opened: false });
  assert.deepEqual(after((row) => row.onDoubleClick?.(mouse())), { renaming: true, opened: false });
});

test("下書きの行: クリックと Space で開く", () => {
  assert.deepEqual(after((row) => row.onClick?.(mouse())), { renaming: false, opened: true });
  assert.deepEqual(after((row) => row.onKeyDown?.(keyPress(" "))), { renaming: false, opened: true });
});
