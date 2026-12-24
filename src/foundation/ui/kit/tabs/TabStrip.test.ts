import assert from "node:assert/strict";
import { createElement, type KeyboardEvent } from "react";
import { renderToString } from "react-dom/server";
import { test, vi } from "vitest";
import { TabStrip } from "./TabStrip";
import { useTabs, type Tabs } from "./useTabs";

/** 最初の描画: 列に tablist と向き、タブに tab・aria-selected・aria-controls、中身に tabpanel を付ける */
test("TabStrip: タブの列とタブ・中身の役割をつなぐ", () => {
  const Probe = () => {
    const tabs = useTabs({ keys: ["a", "b"], value: "b", onChange: () => {}, orientation: "vertical", label: "項目" });
    return createElement(
      "div",
      null,
      createElement(TabStrip<"a" | "b">, { tabs, items: [{ key: "a", label: "A" }, { key: "b", label: "B", closable: true }], onClose: () => {} }),
      createElement("div", tabs.panelProps("b"), "中身"),
    );
  };
  const html = renderToString(createElement(Probe));
  assert.match(html, /role="tablist" aria-label="項目" aria-orientation="vertical"/);
  assert.equal(html.match(/role="tab"/g)?.length, 2);
  const selected = /id="([^"]+)" role="tab" aria-selected="true" aria-controls="([^"]+)"/.exec(html);
  assert.ok(selected);
  assert.match(html, new RegExp(`id="${selected[2]}" role="tabpanel" aria-labelledby="${selected[1]}"`));
  // 閉じるボタンは closable のタブだけ（タブの外に置く）
  assert.equal(html.match(/aria-label="閉じる"/g)?.length, 1);
});

/** → を押したときに、ピントを移したタブと選んだタブ */
function pressRight(selectOnMove?: boolean) {
  const picked: string[] = [];
  let tabs: Tabs<"a" | "b"> | undefined;
  const Probe = () => {
    tabs = useTabs({ keys: ["a", "b"], value: "a", onChange: (key) => picked.push(key), selectOnMove, label: "項目" });
    return null;
  };
  renderToString(createElement(Probe));
  assert.ok(tabs);
  const focused: string[] = [];
  class FakeElement {
    constructor(readonly id: string) {}
    get ownerDocument() {
      return document;
    }
    focus() {
      focused.push(this.id);
    }
  }
  const items = [tabs.tabProps("a").id, tabs.tabProps("b").id].map((id) => new FakeElement(id));
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("document", { activeElement: items[0], getElementById: (id: string) => items.find((x) => x.id === id) ?? null });
  const key = { key: "ArrowRight", code: "ArrowRight", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, currentTarget: new FakeElement("list"), preventDefault: () => {} };
  tabs.listProps.onKeyDown(key as unknown as KeyboardEvent<HTMLElement>);
  assert.deepEqual(focused, [items[1]?.id]);
  return picked;
}

test("useTabs: 矢印は移ったタブを選ぶ。selectOnMove が false なら、ピントを移すだけで選ばない", () => {
  assert.deepEqual(pressRight(), ["b"]);
  assert.deepEqual(pressRight(false), []);
});
