import assert from "node:assert/strict";
import { test } from "vitest";
import { addOpened, EMPTY_FOLD_MEMO, foldKey, foldShownOpen, highlightFoldKeys, movedFoldKey, pressFold, rebuildFoldMemo, type FoldMemo } from "./foldModel";

const memoOf = (memo: Partial<FoldMemo>): FoldMemo => ({ ...EMPTY_FOLD_MEMO, ...memo });

test("rebuildFoldMemo: 前に作り直したときに見えていなかったチャットが見えたら作り直し、減った・同じなら前の覚えのまま", () => {
  const memo = memoOf({ seen: [2, 3], opened: ["1:state:done"], pressed: ["1:state:running"] });
  // 右の欄を閉じた・ボードを開いた（減っただけ）・同じ並び
  assert.equal(rebuildFoldMemo(memo, [2]), memo);
  assert.equal(rebuildFoldMemo(memo, []), memo);
  assert.equal(rebuildFoldMemo(memo, [2, 3]), memo);
  // 右の欄に新しい子チャットのタブが見えた・別のチャットを開いた
  assert.deepEqual(rebuildFoldMemo(memo, [2, 4]), { seen: [2, 4], opened: [], pressed: [] });
  assert.deepEqual(rebuildFoldMemo(memo, [5]), { seen: [5], opened: [], pressed: [] });
});

test("rebuildFoldMemo: A → B → A は戻った A でも作り直し、ボードを見て同じチャットに戻っただけなら作り直さない", () => {
  const atA = rebuildFoldMemo(EMPTY_FOLD_MEMO, [2]);
  const atB = rebuildFoldMemo(addOpened(atA, ["1:state:done"]), [9]);
  assert.deepEqual(atB.opened, []);
  const backToA = rebuildFoldMemo(addOpened(atB, ["2:state:running"]), [2]);
  assert.deepEqual(backToA, { seen: [2], opened: [], pressed: [] });

  const opened = addOpened(atA, ["1:state:done"]);
  const board = rebuildFoldMemo(opened, []);
  assert.equal(rebuildFoldMemo(board, [2]), opened);
});

test("highlightFoldKeys: 目立たせるタスクのある大グループの見出しと、その下の状態の小見出し（完了・取消は大グループの見出しだけ。文字の順。なければ空）", () => {
  const tasks = [
    { number: 1, state: "implementing" as const },
    { number: 2, state: "done" as const },
    { number: 3, state: "implementing" as const },
    { number: 4, state: "spec_writing" as const },
  ];
  assert.deepEqual(highlightFoldKeys(tasks, new Set([3, 2, 1]), 7), [foldKey.phase(7, "done"), foldKey.phase(7, "impl"), foldKey.state(7, "implementing")]);
  assert.deepEqual(highlightFoldKeys(tasks, new Set([4]), 7), [foldKey.phase(7, "spec"), foldKey.state(7, "spec_writing")]);
  // 一覧にない番号（ほかのプロジェクトの番号など）・目立たせるものがない
  assert.deepEqual(highlightFoldKeys(tasks, new Set([99]), 7), []);
  assert.deepEqual(highlightFoldKeys(tasks, new Set(), 7), []);
});

test("addOpened: 足すものがなければ同じ覚えを返す（cell に同じ値を入れて描き直さない）", () => {
  const memo = memoOf({ seen: [2], opened: ["1:phase:impl"] });
  assert.equal(addOpened(memo, ["1:phase:impl"]), memo);
  assert.equal(addOpened(memo, []), memo);
  assert.deepEqual(addOpened(memo, ["1:phase:impl", "1:state:done"]).opened, ["1:phase:impl", "1:state:done"]);
});

test("pressFold: 開いて見えていた見出しを押したら印を付け、畳んで見えていた見出しを押したら外す（変わらなければ同じ覚え）", () => {
  const key = foldKey.phase(1, "done");
  const folded = pressFold(EMPTY_FOLD_MEMO, key, true);
  assert.deepEqual(folded.pressed, [key]);
  assert.equal(pressFold(folded, key, true), folded);
  assert.deepEqual(pressFold(folded, key, false).pressed, []);
  assert.equal(pressFold(EMPTY_FOLD_MEMO, key, false), EMPTY_FOLD_MEMO);
});

test("foldShownOpen: 検索の間はいつも開き、ほかは覚えが開くか、押して畳んだ印がなく一時的に開いていれば開く", () => {
  const base = { searching: false, pressed: false, remembered: false, temporary: false };
  assert.equal(foldShownOpen(base), false);
  assert.equal(foldShownOpen({ ...base, remembered: true }), true);
  assert.equal(foldShownOpen({ ...base, temporary: true }), true);
  // 押して畳んだ見出しは、目立たせる行があっても開かない
  assert.equal(foldShownOpen({ ...base, temporary: true, pressed: true }), false);
  // 印が止めるのは一時的な開きだけ（覚えが開くのは、ほかのウィンドウが開いたとき）
  assert.equal(foldShownOpen({ ...base, remembered: true, pressed: true }), true);
  assert.equal(foldShownOpen({ ...base, pressed: true, searching: true }), true);
});

test("押して畳んだ見出しも、ほかのウィンドウで開けば開き、ほかのウィンドウで畳めば一時的な開きがあっても畳む（ui:fold がそろう）", () => {
  const key = foldKey.phase(1, "done");
  // このウィンドウで、一時的に開いていた見出しを押して畳んだ（印が付き、覚えには「閉じる」を書く）
  const memo = pressFold(memoOf({ seen: [2], opened: [key] }), key, true);
  const shownWith = (remembered: boolean) => foldShownOpen({ searching: false, pressed: memo.pressed.includes(key), remembered, temporary: memo.opened.includes(key) });
  assert.equal(shownWith(false), false);
  // 画面だけの別ウィンドウで同じ見出しを開いた（覚えが「開く」になり、storage の知らせでこのウィンドウにも届く）
  assert.equal(shownWith(true), true);
  // 別ウィンドウでまた畳んだ（印が残っているので、目立たせる行のまとまりでも開かない）
  assert.equal(shownWith(false), false);
});

test("一時的に開いた見出しを押すと畳み、検索の間に 2 回押しても畳んだまま、検索をやめてから押すと開く", () => {
  const key = foldKey.state(1, "done");
  // 押したときは、見えている開閉の逆を覚えと印に書く（useTaskFolds の toggle と同じ順）
  const press = (state: { memo: FoldMemo; remembered: boolean }, searching: boolean) => {
    const shown = foldShownOpen({ searching, pressed: state.memo.pressed.includes(key), remembered: state.remembered, temporary: state.memo.opened.includes(key) });
    return { memo: pressFold(state.memo, key, shown), remembered: !shown };
  };
  const shownOf = (state: { memo: FoldMemo; remembered: boolean }, searching: boolean) =>
    foldShownOpen({ searching, pressed: state.memo.pressed.includes(key), remembered: state.remembered, temporary: state.memo.opened.includes(key) });

  const start = { memo: memoOf({ seen: [2], opened: [key] }), remembered: false };
  assert.equal(shownOf(start, false), true);
  const folded = press(start, false);
  assert.equal(shownOf(folded, false), false);
  // 一時的に開いていた見出しを、押して畳み、もう一度押して開くと覚えにも「開く」が残る
  const reopened = press(folded, false);
  assert.deepEqual(reopened, { memo: memoOf({ seen: [2], opened: [key] }), remembered: true });

  const twiceWhileSearching = press(press(start, true), true);
  assert.equal(shownOf(twiceWhileSearching, true), true);
  assert.equal(shownOf(twiceWhileSearching, false), false);
  assert.equal(shownOf(press(twiceWhileSearching, false), false), true);
});

test("movedFoldKey: フォルダの名前が変わると中のフォルダのキーも変わり、なくなると消える。名前の頭が同じだけのフォルダ・ほかのまとまり・ほかのプロジェクトは変わらない", () => {
  const move = { projectId: 1, from: "画面", to: "見た目", toProjectId: 1 };
  const key = (heading: string, projectId = 1) => foldKey.heading(projectId, heading);
  assert.equal(movedFoldKey(key("画面"), move), key("見た目"));
  assert.equal(movedFoldKey(key("画面/奥"), move), key("見た目/奥"));
  for (const same of [key("画面案"), key("見た目"), key("画面", 2), foldKey.closed(1), foldKey.pending(1)]) assert.equal(movedFoldKey(same, move), same);
  assert.equal(movedFoldKey(key("画面/奥"), { ...move, to: null }), null);
  assert.equal(movedFoldKey(key("画面/奥"), { ...move, to: "画面", toProjectId: 2 }), key("画面/奥", 2));
});
