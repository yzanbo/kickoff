import { useRef, useState } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import { swapContributions } from "@/foundation/ui/points";
import { mount, run } from "@/foundation/ui/testing/render";
import { workplaceFilesSources } from "@/foundation/ui/workplace/workplaceFiles";
import { useSuggest, type SuggestController } from "./useSuggest";

// @ の候補（作業場所のファイル）を出す欄。type は文とキャレットを一緒に変える（打ったのと同じ）
async function setup(projectId: number) {
  onTestFinished(swapContributions([workplaceFilesSources.item({ files: async () => ({ files: ["src/a.ts", "src/ab.ts", "src/abc.ts"], truncated: false }) as never })]));
  let now!: { suggest: SuggestController; setText: (t: string) => void };
  function Part({ tell }: { tell: (v: typeof now) => void }) {
    const [text, setText] = useState("");
    const ref = useRef<HTMLTextAreaElement>(null);
    const suggest = useSuggest({ target: projectId, text, setText, textareaRef: ref });
    tell({ suggest, setText });
    const { handleKey } = suggest;
    return <textarea ref={ref} value={text} readOnly onKeyDown={handleKey} />;
  }
  const m = await mount(() => <Part tell={(v) => (now = v)} />);
  const key = (name: string) => run(() => m.host.querySelector("textarea")?.dispatchEvent(new KeyboardEvent("keydown", { key: name, code: name, bubbles: true, cancelable: true })));
  const type = (text: string) => run(() => (now.setText(text), now.suggest.onCaret(text.length)));
  return { type, key, suggest: () => now.suggest };
}

test("候補: 打つたびに先頭を選び直す。打っていなければ、選んだ候補のまま", async () => {
  const t = await setup(9301);
  await t.type("@a");
  await vi.waitFor(() => expect(t.suggest().items.length).toBe(3));
  await t.key("ArrowDown");
  await t.key("ArrowDown");
  expect(t.suggest().index).toBe(2);
  await t.type("@ab");
  expect({ index: t.suggest().index, items: t.suggest().items.length }).toEqual({ index: 0, items: 2 });
});

test("候補: 閉じたら同じ所で打ち続けている間は出さず、別の所で打ち始めたら出す", async () => {
  const t = await setup(9302);
  await t.type("@a");
  expect(t.suggest().open).toBe(true);
  await t.key("Escape");
  expect(t.suggest().open).toBe(false);
  await t.type("@ab");
  expect(t.suggest().open).toBe(false);
  await t.type("@ab を見て @a");
  expect(t.suggest().open).toBe(true);
  // 初めに閉じた所も、離れたあとならまた出す
  await t.type("@a");
  expect(t.suggest().open).toBe(true);
});
