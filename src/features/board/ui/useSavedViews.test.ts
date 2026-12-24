import assert from "node:assert/strict";
import { test } from "vitest";
import { openStoredViews } from "@/foundation/ui/hooks/useNamedViews";
import { readSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { DEFAULT_BOARD_VIEW, type BoardKind, type BoardLayoutState } from "./layout";
import { parseSavedViews } from "./savedViews";
import { storage } from "./storage";
import { openSavedViews } from "./useSavedViews";

installMemoryStorage();

const { viewsAll, viewsProject, viewSelectedAll, viewSelectedProject } = storage.settings;

/** ボードと、その保存したビューのタブ（描くたびに、いまの見え方と設定を読んで作る。useSavedViews と同じ） */
function openBoard(kind: BoardKind) {
  let view = DEFAULT_BOARD_VIEW[kind];
  const change = (patch: Partial<BoardLayoutState>) => void (view = { ...view, ...patch });
  const [views, selected] = kind === "all" ? [viewsAll, viewSelectedAll] : [viewsProject, viewSelectedProject];
  const tabs = () => openSavedViews(openStoredViews(views, readSetting(views), parseSavedViews), { kind, view, patch: change }, readSetting(selected));
  return {
    change,
    tabs,
    view: () => view,
    /** タブを名前で押す */
    press: (name: string) => tabs().apply(tabs().views.find((v) => v.name === name)!),
    /** 選択中の印の付くビューと、「今のビューを新規保存」を押せない理由のビュー */
    marks: () => [tabs().active?.name, tabs().duplicate?.name],
  };
}

test("表示項目だけを変えた見え方も、新しいビューに保存でき、選択中の印は保存したビューに付く", () => {
  const board = openBoard("project");
  assert.deepEqual(board.marks(), ["グループボード", "グループボード"]);
  board.change({ cardHidden: ["model"] });
  assert.deepEqual(board.marks(), ["グループボード", undefined]);
  board.tabs().save("費用も見る");
  assert.deepEqual(board.marks(), ["費用も見る", "費用も見る"]);
  assert.deepEqual(board.tabs().views.at(-1)?.state, board.view());
});

test("表示項目を持たないビューを押すと、表示項目はそのままで、選択中の印だけが移る", () => {
  const board = openBoard("project");
  board.change({ cardHidden: ["model"] });
  board.tabs().save("費用も見る");
  board.press("グループボード");
  assert.deepEqual(board.marks(), ["グループボード", "費用も見る"]);
  assert.deepEqual(board.view().cardHidden, ["model"]);
  board.press("状態ボード");
  assert.deepEqual(board.marks(), ["状態ボード", undefined]);
  board.press("費用も見る");
  assert.deepEqual(board.marks(), ["費用も見る", "費用も見る"]);
});

test("表示項目だけを変えたビューも、いまの見え方で上書きでき、上書きしたビューに選択中の印が付く", () => {
  const board = openBoard("project");
  const byName = (name: string) => board.tabs().views.find((v) => v.name === name)!;
  board.tabs().save("写し");
  assert.equal(board.tabs().same(byName("グループボード")), true);
  board.change({ cardHidden: ["model"] });
  assert.deepEqual([board.tabs().same(byName("グループボード")), board.tabs().same(byName("写し"))], [false, false]);
  board.tabs().overwrite(byName("写し").id);
  assert.deepEqual([board.tabs().same(byName("写し")), ...board.marks()], [true, "写し", "写し"]);
  board.tabs().overwrite(byName("グループボード").id);
  assert.deepEqual([board.tabs().same(byName("グループボード")), ...board.marks()], [true, "グループボード", "グループボード"]);
});

test("最後に選んだビューは、全プロジェクトのボードとプロジェクトのボードで別に覚える", () => {
  const boards = { all: openBoard("all"), project: openBoard("project") };
  for (const board of Object.values(boards)) board.change({ cardHidden: ["model"] });
  boards.all.tabs().save("全部の費用");
  assert.deepEqual([boards.all.marks()[0], boards.project.marks()[0]], ["全部の費用", "グループボード"]);
  boards.project.tabs().save("費用");
  boards.all.press("プロジェクト別グループボード");
  assert.deepEqual([boards.all.marks()[0], boards.project.marks()[0]], ["プロジェクト別グループボード", "費用"]);
});
