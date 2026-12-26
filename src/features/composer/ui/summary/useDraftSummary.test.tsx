import { useRef } from "react";
import { expect, test, vi } from "vitest";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { memoryDraft, useDraftText, type ComposerDraft } from "@/features/composer/ui/composerDraft";
import { useDraftSummary, type DraftSummaryState } from "./useDraftSummary";

async function setup(text: string) {
  installMemoryStorage();
  vi.stubGlobal("fetch", async () => Response.json({ error: "切れました" }, { status: 500 }));
  // 案の片付け（残さない書きかけは欄が消えたら消す）に当たらない名前にする
  const draft: ComposerDraft = { ...memoryDraft({ text }), id: `test:${text}` };
  let summary!: DraftSummaryState;
  function Part({ tell }: { tell: (s: DraftSummaryState) => void }) {
    const [value, setText] = useDraftText(draft);
    const field = useRef<HTMLTextAreaElement>(null);
    const root = useRef<HTMLDivElement>(null);
    tell(useDraftSummary({ draft, textareaRef: field, rootRef: root, provider: "claude", text: value, setText }));
    return (
      <div ref={root}>
        <textarea ref={field} value={value} onChange={() => {}} />
      </div>
    );
  }
  const m = await mount(() => <Part tell={(s) => (summary = s)} />);
  return { m, summary: () => summary, ask: () => run(() => summary.run({ pick: null, instruction: null })), type: (next: string) => run(() => draft.write({ text: next })) };
}

test("頼めない理由は、次に打つまで出す（裏に回して戻しても残る）", async () => {
  const t = await setup("短い");
  await t.ask();
  const reason = t.summary().error;
  expect(reason).toBeTruthy();
  await t.m.toBack();
  await t.m.toFront();
  expect(t.summary().error).toBe(reason);
  await t.type("短い文");
  expect(t.summary().error).toBe(null);
});

test("要約に失敗した文は、次に打つまで出す（裏に回して戻しても残る）", async () => {
  const t = await setup("長い文を書いています。".repeat(60));
  await t.ask();
  await vi.waitFor(() => expect(t.summary().entry?.phase).toBe("failed"));
  await t.m.toBack();
  await t.m.toFront();
  expect(t.summary().entry?.phase).toBe("failed");
  await t.type("書き直した文");
  expect({ entry: t.summary().entry, error: t.summary().error }).toEqual({ entry: undefined, error: null });
});
