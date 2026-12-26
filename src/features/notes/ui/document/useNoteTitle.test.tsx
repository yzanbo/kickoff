import { expect, onTestFinished, test } from "vitest";
import { mount, run } from "@/foundation/ui/testing/render";
import { hasUnsaved, onUnsavedChange } from "@/foundation/ui/document/unsaved";
import { swapContributions } from "@/foundation/ui/points";
import { useNoteTitle } from "./useNoteTitle";

type Title = ReturnType<typeof useNoteTitle>;
function Part({ path, tell }: { path: string; tell: (t: Title) => void }) {
  tell(useNoteTitle({ projectId: 9004, area: "notes", path, save: async () => true, rename: async () => null, onRenamed: () => {} }));
  return null;
}

test("題名を書き始めた・元に戻したら、書きかけの有無が変わったことを知らせる（ゴミ箱に入ったノートのタブは、この知らせで閉じる）", async () => {
  // 題は拡張点の名前の読み替えを通る
  onTestFinished(swapContributions([]));
  let title!: Title;
  await mount(() => <Part path="a.md" tell={(t) => (title = t)} />);
  const seen: boolean[] = [];
  onTestFinished(onUnsavedChange(() => void seen.push(hasUnsaved(() => true))));
  await run(() => title.setTitle("b"));
  await run(() => title.setTitle("a"));
  expect(seen).toEqual([true, false]);
});

test("別のファイルへ移ったら、題名の書きかけを捨てて、そのファイルの題名にする", async () => {
  onTestFinished(swapContributions([]));
  let title!: Title;
  let path = "a.md";
  const m = await mount(() => <Part path={path} tell={(t) => (title = t)} />);
  await run(() => title.setTitle("書きかけ"));
  expect(title.titleChanged).toBe(true);
  path = "b.md";
  await m.draw();
  expect([title.title, title.titleChanged]).toEqual(["b", false]);
});
