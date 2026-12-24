import assert from "node:assert/strict";
import { test } from "vitest";
import { openStoredViews } from "@/foundation/ui/hooks/useNamedViews";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { storage } from "./storage";
import { openSidebarViews } from "./useSidebarViews";
import { parseSidebarViews } from "./viewFields";
import { applySidebarView, readSidebarView, type SidebarView, type SidebarViewState } from "./viewSettings";

installMemoryStorage();

const { savedViews, viewSelected } = storage.settings;

/** 画面を描いたとき（useSidebarViews と同じく、いまの設定を読んで作る） */
const render = () => openSidebarViews(openStoredViews(savedViews, readSetting(savedViews), parseSidebarViews), readSidebarView(), readSetting(viewSelected));

/** wide と、そこから 1 か所だけ変えた見え方（どれも互いに違う） */
const wide = (): SidebarViewState => ({ ...readSidebarView(), layout: "stack", projectCompact: false, chatCompact: false });
const compact = (): SidebarViewState => ({ ...wide(), chatCompact: true });
const tight = (): SidebarViewState => ({ ...wide(), projectCompact: true });

/** ビュー A（wide）と B（compact）を覚え、A を選んだところから始める */
function start(): { a: SidebarView; b: SidebarView } {
  const [a, b] = [
    { id: "a", name: "A", state: wide() },
    { id: "b", name: "B", state: compact() },
  ];
  writeSetting(savedViews, [a, b]);
  render().apply(a);
  assert.equal(render().active?.id, "a");
  return { a, b };
}

test("新しいビューの中身を変えると、いまの見え方にも当たる（足したときは、元にしたビューと同じ見え方）", () => {
  start();
  const id = render().save("新しい");
  assert.equal(render().active?.id, id);
  render().update(id, tight());
  assert.deepEqual(readSidebarView(), tight());
  assert.equal(render().active?.id, id);
});

test("選んでいるビューの中身を変えて、最後に選んだビューと同じ見え方になっても、選んでいるものは移らない（続きの変更も当たる）", () => {
  start();
  // ⚙ で B と同じ見え方にすると、B を選んでいるものとみなす（最後に選んだのは A のまま）
  applySidebarView(compact());
  assert.equal(render().selected?.id, "b");
  render().update("b", wide());
  assert.equal(render().active?.id, "b");
  render().update("b", tight());
  assert.deepEqual(readSidebarView(), tight());
  assert.equal(render().active?.id, "b");
});

test("選んでいないビューの中身を変えても、いまの見え方と、選んでいるものは変わらない", () => {
  start();
  render().update("b", tight());
  assert.deepEqual(readSidebarView(), wide());
  assert.equal(render().active?.id, "a");
  assert.deepEqual(render().views[1]?.state, tight());
});

test("⚙ で変えた見え方がどのビューにも合わなければ、上書きの先は最後に選んだビュー（上書きすると、また選択中になる）", () => {
  const { a } = start();
  render().set({ projectCompact: true });
  assert.deepEqual([render().active, render().selected?.id], [undefined, "a"]);
  render().overwrite(a.id);
  assert.equal(render().active?.id, "a");
  assert.deepEqual(render().views[0]?.state, tight());
});

test("ほかのビューを上書きしたら、⚙ で続けて変えても、次の上書きの先はそのビュー（前に選んだビューに戻らない）", () => {
  const { b } = start();
  render().set({ projectCompact: true });
  render().overwrite(b.id);
  assert.equal(render().active?.id, "b");
  render().set({ chatCompact: true });
  assert.deepEqual([render().active, render().selected?.id], [undefined, "b"]);
  assert.deepEqual(render().views[0]?.state, wide());
});
