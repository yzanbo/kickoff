import { createRef, type ReactNode } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import { ChatScreenContext, TimelineNavContext, type ChatScreenValue, type TimelineNav } from "@/features/chat/ui";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import type { PromptEntry } from "./promptHistory";
import { PromptsChip } from "./PromptsChip";

const entry = (id: number, text: string): PromptEntry => ({ id, text, label: text, at: "2026-11-01T00:00:00.000Z", attachments: [], compactKind: null, answers: null, cleared: false });

function Screen({ screen, children }: { screen: ChatScreenValue; children: ReactNode }) {
  return (
    <ChatScreenContext.Provider value={screen}>
      <TimelineNavContext.Provider value={{ jumpTo: () => {} } as unknown as TimelineNav}>{children}</TimelineNavContext.Provider>
    </ChatScreenContext.Provider>
  );
}

async function setup() {
  installMemoryStorage();
  const missing = { showPopover: () => {}, hidePopover: () => {}, checkVisibility: () => true };
  for (const [name, value] of Object.entries(missing)) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value });
    onTestFinished(() => void Reflect.deleteProperty(HTMLElement.prototype, name));
  }
  const rects = vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([new DOMRect()] as unknown as DOMRectList);
  onTestFinished(() => rects.mockRestore());
  // 見えるところへ動かした行と、そのとき一覧を出し終えていたか（出すのと同じ effect が場所を決める）
  const scrolled: { text: string; placed: boolean }[] = [];
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
    scrolled.push({ text: this.querySelector(".prompt-text")?.textContent ?? "", placed: this.closest<HTMLElement>(".prompts-popover")?.style.left !== "" });
  });
  onTestFinished(() => scroll.mockRestore());
  const screen = { chatId: 1, projectId: 1, root: createRef() } as unknown as ChatScreenValue;
  let prompts = [entry(1, "直して"), entry(2, "調べて"), entry(3, "直したか見て")];
  const m = await mount(() => (
    <Screen screen={screen}>
      <PromptsChip prompts={prompts} />
    </Screen>
  ));
  const field = () => document.querySelector<HTMLInputElement>(".prompts-popover input")!;
  return {
    toggle: () => run(() => m.host.querySelector<HTMLButtonElement>("button")!.click()),
    type: (text: string) =>
      run(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), text);
        field().dispatchEvent(new Event("input", { bubbles: true }));
      }),
    up: () => run(() => field().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", code: "ArrowUp", bubbles: true, cancelable: true }))),
    active: () => document.querySelector(".prompt-row.active .prompt-text")?.textContent,
    lastScroll: () => scrolled.at(-1),
    setPrompts: (next: PromptEntry[]) => ((prompts = next), m.draw()),
    prompts: () => prompts,
  };
}

test("開き直しても、一覧を出したあとで、いちばん下の新しい指示を見えるところへ動かす", async () => {
  const t = await setup();
  await t.toggle();
  expect({ active: t.active(), scroll: t.lastScroll() }).toEqual({ active: "直したか見て", scroll: { text: "直したか見て", placed: true } });
  await t.toggle();
  await t.toggle();
  expect({ active: t.active(), scroll: t.lastScroll() }).toEqual({ active: "直したか見て", scroll: { text: "直したか見て", placed: true } });
});

test("絞り込んだ・新しい指示が届いたら、いちばん下を選び直す。それ以外では選んだ行のまま", async () => {
  const t = await setup();
  await t.toggle();
  await t.type("直");
  expect(t.active()).toBe("直したか見て");
  await t.up();
  expect(t.active()).toBe("直して");
  await t.type("");
  expect(t.active()).toBe("直したか見て");
  await t.up();
  await t.setPrompts([...t.prompts()]);
  expect(t.active()).toBe("調べて");
  await t.setPrompts([...t.prompts(), entry(4, "コミットして")]);
  expect(t.active()).toBe("コミットして");
});
