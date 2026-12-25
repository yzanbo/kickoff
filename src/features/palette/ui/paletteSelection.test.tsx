import { useState } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import { swapContributions } from "@/foundation/ui/points";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { typeInto } from "@/foundation/ui/testing/typeInto";
import { CommandPalette } from "./CommandPalette";
import type { PaletteItem } from "./paletteItem";
import { paletteSources, type PaletteRows } from "./sources";

const row = (text: string): PaletteItem => ({ key: text, label: text, text, hint: "", icon: null });

// 届く行を、テストから入れ替えられる探す対象
async function open(first: readonly string[]) {
  installMemoryStorage();
  let deliver!: (names: readonly string[]) => void;
  function useItems(): PaletteRows {
    const [rows, setRows] = useState<PaletteRows>(() => ({ items: first.map(row) }));
    deliver = (names) => setRows({ items: names.map(row) });
    return rows;
  }
  onTestFinished(swapContributions([paletteSources.item({ id: "t", label: "行", order: 10, byDefault: true, idleHeading: "行", useItems })]));
  // jsdom にないもの: CSS.escape と、dialog を出す・閉じる
  vi.stubGlobal("CSS", { escape: (text: string) => text });
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
  const { host } = await mount(() => <CommandPalette onClose={() => {}} />, { strict: true });
  const input = host.querySelector("input")!;
  const picked = () => host.querySelector('[role="option"][aria-selected="true"] .palette-label')?.textContent;
  return { input, picked, deliver: (names: readonly string[]) => run(() => deliver(names)), down: () => run(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", bubbles: true, cancelable: true }))) };
}

test("あとから行が届いて並びが変わっても、同じ行を選び続ける。その行がなくなったら、位置のまま", async () => {
  const p = await open(["ab1", "ab2", "ab3"]);
  await p.down();
  expect(p.picked()).toBe("ab2");
  await p.deliver(["ab0", "ab1", "ab2", "ab3"]);
  expect(p.picked()).toBe("ab2");
  await p.deliver(["ab0", "ab1", "ab3", "ab4"]);
  expect(p.picked()).toBe("ab3");
});

test("打った言葉を変えたら先頭を選ぶ。↑↓ で選び直したものは、描き直しても残す", async () => {
  const p = await open(["ab1", "ab2", "ac3", "ac4"]);
  await p.down();
  await p.down();
  await typeInto(p.input, "a");
  expect(p.picked()).toBe("ab1");
  await p.down();
  expect(p.picked()).toBe("ab2");
  await typeInto(p.input, "ac");
  expect(p.picked()).toBe("ac3");
});
