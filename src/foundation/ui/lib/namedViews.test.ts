import assert from "node:assert/strict";
import { test } from "vitest";
import { activeViewOf, openViewList, parseNamedViews, sameViewExistsText, viewNameRefusal, type NamedView } from "./namedViews";

type Stored = NamedView<Readonly<Record<string, unknown>>>;
type State = { n: number };

const view = (id: string, n = 0): Stored => ({ id, name: `v${id}`, state: { n } });
/** 中身の読めないビュー（n が数でない） */
const unreadable = (id: string): Stored => ({ id, name: `v${id}`, state: { n: "?" } });
const parse = (list: readonly NamedView[]) => parseNamedViews(list, (state): State | undefined => (typeof (state as State).n === "number" ? { n: (state as State).n } : undefined));

/** 保存してある一覧の代わり（操作のたびに、保存してある一覧へ変更を加える） */
function store(initial: readonly Stored[]) {
  let list = initial;
  return {
    ids: () => list.map((v) => v.id),
    list: () => list,
    open: () => openViewList(list, parse, (edit) => (list = edit(list))),
  };
}
const shownIds = (s: ReturnType<typeof store>) => s.open().views.map((v) => v.id);

test("parseNamedViews: 中身の読めるビューだけを、並びのまま取り出す", () => {
  assert.deepEqual(parse([view("1", 3), unreadable("x"), view("2")]), [view("1", 3), view("2")]);
});

test("openViewList: 保存（いちばん後ろに足して ID を返す）・名前の変更・上書き・削除・並べ替え", () => {
  const s = store([view("1"), view("2")]);
  const id = s.open().save("新しいビュー", { n: 5 });
  assert.deepEqual(s.list().at(-1), { id, name: "新しいビュー", state: { n: 5 } });
  s.open().rename(id, "フィード");
  s.open().update("1", { n: 9 });
  assert.deepEqual(s.open().views, [view("1", 9), view("2"), { id, name: "フィード", state: { n: 5 } }]);
  s.open().move(id, "1", "before");
  assert.deepEqual(s.ids(), [id, "1", "2"]);
  s.open().remove("1");
  assert.deepEqual(s.ids(), [id, "2"]);
});

test("openViewList: move は target の前・後ろへ動かし、ないビューならそのまま", () => {
  const moved = (id: string, target: string, side: "before" | "after") => {
    const s = store(["a", "b", "c", "d"].map((x) => view(x)));
    s.open().move(id, target, side);
    return s.ids();
  };
  assert.deepEqual(moved("a", "c", "after"), ["b", "c", "a", "d"]);
  assert.deepEqual(moved("d", "a", "before"), ["d", "a", "b", "c"]);
  assert.deepEqual(moved("b", "d", "before"), ["a", "c", "b", "d"]);
  assert.deepEqual(moved("x", "a", "before"), ["a", "b", "c", "d"]);
  assert.deepEqual(moved("a", "x", "after"), ["a", "b", "c", "d"]);
});

test("openViewList: どの操作のあとも、読めないビューは元の位置に残る", () => {
  const start = () => store([view("1"), unreadable("x"), view("2"), view("3")]);
  const after = (edit: (list: ReturnType<ReturnType<typeof start>["open"]>) => void) => {
    const s = start();
    edit(s.open());
    assert.deepEqual(s.list().find((v) => v.id === "x"), unreadable("x"), "中身も変えない");
    return s.ids();
  };
  assert.deepEqual(after((l) => l.save("a", { n: 1 })).slice(0, 4), ["1", "x", "2", "3"]);
  assert.deepEqual(after((l) => l.rename("2", "a")), ["1", "x", "2", "3"]);
  assert.deepEqual(after((l) => l.update("2", { n: 1 })), ["1", "x", "2", "3"]);
  assert.deepEqual(after((l) => l.remove("2")), ["1", "x", "3"]);
  assert.deepEqual(after((l) => l.move("3", "2", "before")), ["1", "x", "3", "2"]);
});

test("openViewList: 読めないビューがどこにあっても、画面に出る並びは、読めたものだけで並べ替えたときと同じ", () => {
  const ids = ["a", "b", "c", "d"];
  for (let at = 0; at <= ids.length; at++) {
    for (const id of ids) {
      for (const target of ids) {
        for (const side of ["before", "after"] as const) {
          const plain = store(ids.map((x) => view(x)));
          const mixed = store([...ids.slice(0, at).map((x) => view(x)), unreadable("x"), ...ids.slice(at).map((x) => view(x))]);
          plain.open().move(id, target, side);
          mixed.open().move(id, target, side);
          assert.deepEqual(shownIds(mixed), plain.ids(), `${at} 番目に読めないビュー: ${id} を ${target} の ${side}`);
          assert.ok(mixed.ids().includes("x"));
        }
      }
    }
  }
});

test("activeViewOf: 合うビューのうち、最後に選んだもの → 中身まで同じもの → いちばん前。合わないビューは、選んでいても返さない", () => {
  const views = [view("1", 1), view("2", 2), view("3", 3), view("4", 3)];
  const active = (selectedId: string, min: number, exact?: number) =>
    activeViewOf(views, selectedId, (v) => Number(v.state.n) >= min, exact === undefined ? undefined : (v) => v.state.n === exact)?.id;
  assert.deepEqual([active("4", 2, 3), active("2", 2, 3), active("1", 2, 3), active("", 2, 3)], ["4", "2", "3", "3"]);
  assert.deepEqual([active("", 2, 9), active("1", 2, 1)], ["2", "2"], "中身まで同じものがない・合わないなら、いちばん前");
  assert.deepEqual([active("4", 3), active("1", 3), active("4", 9)], ["4", "3", undefined], "exact を省けば、合うものはどれも同じ");
});

test("viewNameRefusal: 同じ一覧の同じ名前は断る（前後の空白・全角半角・大文字小文字は区別しない）。名前を変えるビュー自身は除く", () => {
  const views = [view("1"), { ...view("2"), name: "Review" }];
  const taken = (name: string) => `「${name}」というビューはもうあります`;
  assert.equal(viewNameRefusal(views, "v1"), taken("v1"));
  assert.equal(viewNameRefusal(views, " V1 "), taken(" V1 "));
  assert.equal(viewNameRefusal(views, "ｒｅｖｉｅｗ"), taken("ｒｅｖｉｅｗ"));
  assert.equal(viewNameRefusal(views, "v3"), null);
  assert.equal(viewNameRefusal(views, "v1", { exceptId: "1" }), null);
  assert.equal(viewNameRefusal(views, "review", { exceptId: "1" }), taken("review"));
});

test("viewNameRefusal: 同じ見え方のビューがあれば断る。同じ名前のほうを先に言う", () => {
  const views = [view("1"), view("2")];
  assert.equal(viewNameRefusal(views, "新しいビュー", { same: views[1] }), sameViewExistsText("v2"));
  assert.equal(viewNameRefusal(views, "v1", { same: views[1] }), "「v1」というビューはもうあります");
  assert.equal(viewNameRefusal(views, "新しいビュー", { same: undefined }), null);
});
