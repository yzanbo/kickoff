import { expect, test } from "vitest";
import type { Attachment } from "@shared/chat/types";
import { mount, run } from "@/foundation/ui/testing/render";
import { memoryDraft, type ComposerDraft } from "./composerDraft";
import { useDraftFiles } from "./useDraftFiles";

type Files = ReturnType<typeof useDraftFiles>;
const file = (id: string): Attachment => ({ id, name: `${id}.txt`, mime: "text/plain", size: 1 }) as Attachment;

async function setup(first: ComposerDraft) {
  let files!: Files;
  let draft = first;
  function Part({ draft, tell }: { draft: ComposerDraft; tell: (f: Files) => void }) {
    tell(useDraftFiles(draft));
    return null;
  }
  const m = await mount(() => <Part draft={draft} tell={(f) => (files = f)} />);
  return { m, files: () => files, names: () => files.attachments.map((a) => a.id), switchTo: (next: ComposerDraft) => ((draft = next), m.draw()) };
}
const saved = (draft: ComposerDraft) => draft.read().attachments.map((a) => a.id);

test("裏にいる間に下書きへ足した添付が、表へ戻したら入力欄に出て、下書きからも消えない", async () => {
  const draft = memoryDraft({ attachments: [file("a")] });
  const t = await setup(draft);
  await t.m.toBack();
  await run(() => draft.write({ attachments: [file("a"), file("b")] }));
  await t.m.toFront();
  expect({ shown: t.names(), saved: saved(draft) }).toEqual({ shown: ["a", "b"], saved: ["a", "b"] });
});

test("残す先が替わったら、その先の添付に入れ替え、どちらの下書きも書き換えない", async () => {
  const [one, two] = [memoryDraft({ attachments: [file("a")] }), memoryDraft({ attachments: [file("b")] })];
  const t = await setup(one);
  await t.switchTo(two);
  expect({ shown: t.names(), one: saved(one), two: saved(two) }).toEqual({ shown: ["b"], one: ["a"], two: ["b"] });
  // 替えたあとに裏へ回しても、足された分を前の覚えで消さない
  await t.m.toBack();
  await run(() => two.write({ attachments: [file("b"), file("c")] }));
  await t.m.toFront();
  expect({ shown: t.names(), two: saved(two) }).toEqual({ shown: ["b", "c"], two: ["b", "c"] });
});

test("替えた先で添付を外して裏から戻しても、外した添付は戻らない", async () => {
  const [one, two] = [memoryDraft(), memoryDraft({ attachments: [file("b")] })];
  const t = await setup(one);
  await t.switchTo(two);
  await run(() => t.files().removeFile(t.files().files[0].key));
  expect(saved(two)).toEqual([]);
  await t.m.toBack();
  await t.m.toFront();
  expect({ shown: t.names(), two: saved(two) }).toEqual({ shown: [], two: [] });
});

test("表にいる間にほかの入力欄が足した添付にも合わせる", async () => {
  const draft = memoryDraft();
  const t = await setup(draft);
  await run(() => draft.write({ attachments: [file("a")] }));
  expect(t.names()).toEqual(["a"]);
});
