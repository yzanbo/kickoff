import assert from "node:assert/strict";
import { test } from "vitest";
import { parseKeySteps, parseKeyText, shortcutRowHits, shortcutRowMatcher } from "./shortcutQuery";
import { makeShortcutRow } from "./testing";

test("parseKeyText: 記号・英語の名前・+ でのつなぎを、修飾キーの組とキーに読む", () => {
  const read = (text: string) => {
    const parsed = parseKeyText(text);
    return parsed && [[...parsed.mods].sort().join("+"), parsed.key];
  };
  assert.deepEqual(read("⇧⌘U"), ["mod+shift", "u"]);
  assert.deepEqual(read("cmd shift u"), ["mod+shift", "u"]);
  assert.deepEqual(read("cmd+shift+u"), ["mod+shift", "u"]);
  assert.deepEqual(read("⌘+"), ["mod", "+"]);
  assert.deepEqual(read("cmd++"), ["mod", "+"]);
  assert.deepEqual(read("return"), ["", "enter"]);
  assert.deepEqual(read("⌘"), ["mod", ""]);
  assert.equal(read("新しい チャット"), null);
});

/** 名前とキーだけを決めた行（効く場所・まとまりの名前は合わない文にする） */
const rowOf = (title: string, each_keys: string[] = []) => makeShortcutRow({ title, where: "-", group: "-", each_keys });
const matches = (query: string, title: string, each_keys: string[] = []) => shortcutRowMatcher(query)(rowOf(title, each_keys));

test("shortcutRowMatcher: 空の文はどれにも合い、名前は大文字・小文字によらず一部で合う", () => {
  assert.equal(matches("  ", "何でも"), true);
  assert.equal(matches("git", "Git の変更"), true);
  assert.equal(matches("git", "新しいチャット", ["⌘N"]), false);
});

test("shortcutRowHits: 名前・効く場所・まとまりの名前の見つかった所をすべてと、合ったキーを返す（合わなければ null）", () => {
  const hits = shortcutRowHits("docker");
  assert.deepEqual(hits(makeShortcutRow({ title: "全 Docker を開く", where: "Docker と docker", group: "-", each_keys: [] })), {
    title: [[2, 8]],
    where: [[0, 6], [9, 15]],
    group: [],
    keys: [],
  });
  assert.equal(hits(rowOf("新しいチャット", ["⌘N"])), null);
  assert.deepEqual(shortcutRowHits("⌘K")(rowOf("検索・移動", ["⌘K", "⌘L"])), { title: [], where: [], group: [], keys: [[[0, 2]], []] });
  // 空の文は、どれも印なしで合う
  assert.deepEqual(shortcutRowHits(" ")(rowOf("何でも", ["⌘K"])), { title: [], where: [], group: [], keys: [[]] });
});

test("shortcutRowHits: 1 文字でも名前とキーの両方で探す", () => {
  assert.equal(matches("k", "全 Docker を開く"), true);
  assert.equal(matches("k", "検索・移動", ["⌘K"]), true);
  assert.equal(matches("k", "新しいチャット", ["⌘N"]), false);
  // 大文字・小文字によらず、見つかった所をすべて（Kickoff の K と k）
  assert.deepEqual(shortcutRowHits("K")(rowOf("Kickoff を隠す", ["⌘H"]))?.title, [[0, 1], [3, 4]]);
  assert.deepEqual(shortcutRowHits("k")(rowOf("Kickoff を隠す", ["⌘H"]))?.title, [[0, 1], [3, 4]]);
});

test("shortcutRowHits: キーの表示には、探した部分だけに印を付ける", () => {
  const keyMarks = (query: string, label: string) => shortcutRowHits(query)(rowOf("-", [label]))?.keys;
  // キーの名前だけなら名前だけ、修飾キーだけならその修飾キーだけ、両方なら隣り合う印をつないで全部
  assert.deepEqual(keyMarks("K", "⌘K"), [[[1, 2]]]);
  assert.deepEqual(keyMarks("⌘", "⇧⌘K"), [[[1, 2]]]);
  assert.deepEqual(keyMarks("⌘K", "⌘K"), [[[0, 2]]]);
  assert.deepEqual(keyMarks("enter", "⇧⌘Enter"), [[[2, 7]]]);
  // + でつなぐ表示（Mac のほか）も部分ごとに
  assert.deepEqual(keyMarks("k", "Ctrl+Shift+K"), [[[11, 12]]]);
  assert.deepEqual(keyMarks("shift", "Ctrl+Shift+K"), [[[5, 10]]]);
});

test("shortcutRowMatcher: キーは修飾キーの組とキーで比べる（修飾キーだけなら、それを含むキー）", () => {
  const keys = (query: string, labels: string[]) => matches(query, "-", labels);
  assert.equal(keys("cmd shift u", ["⇧⌘U"]), true);
  assert.equal(keys("⌘⇧U", ["⇧⌘U"]), true);
  // キーまで書いたら修飾キーの組はちょうど同じ（⇧⌘Enter で ⌘Enter は合わない）
  assert.equal(keys("⇧⌘Enter", ["⌘Enter"]), false);
  assert.equal(keys("⌘Enter", ["⇧⌘Enter"]), false);
  assert.equal(keys("return", ["Enter"]), true);
  // キーの名前だけの文は、修飾キーによらずそのキーに合う（K で ⌘K・⇧⌘K も出す）
  assert.equal(keys("K", ["⌘K"]), true);
  assert.equal(keys("k", ["⇧⌘K"]), true);
  assert.equal(keys("esc", ["⌘Esc"]), true);
  assert.equal(keys("K", ["⌘L"]), false);
  // 修飾キーだけの文は、それを含むキーに合う
  assert.equal(keys("⌥", ["⌥⌘↑"]), true);
  assert.equal(keys("⌥", ["⌘↑"]), false);
  // 1〜9 をまとめた項目は 1 つずつのキーで比べる
  assert.equal(keys("⌃3", ["⌃1", "⌃2", "⌃3"]), true);
});

test("shortcutRowMatcher: 行の名前・効く場所・まとまりの名前と、1 つずつのキーで見る", () => {
  const row = makeShortcutRow({ group: "プロジェクト・サイドバー", title: "n 番目のプロジェクト", where: "どこでも", keys: ["⌃1〜⌃9"], each_keys: ["⌃1", "⌃2", "⌃3"] });
  const matchesRow = (query: string) => shortcutRowMatcher(query)(row);
  assert.deepEqual(["番目", "どこでも", "サイドバー", "⌃2", "ctrl 3"].map(matchesRow), [true, true, true, true, true]);
  // チップの表示（⌃1〜⌃9）では比べない
  assert.deepEqual(["⌘2", "⌃1〜⌃9", "設定"].map(matchesRow), [false, false, false]);
});

test("parseKeySteps: 2 回押すキーを 1 回目と 2 回目に読む。1 回目に ⌘・⌥・⌃ のない 2 つは名前の文", () => {
  const read = (text: string) => parseKeySteps(text)?.map((step) => `${[...step.mods].sort().join("+")}:${step.key}`) ?? null;
  assert.deepEqual(read("⌘K ⌘S"), ["mod:k", "mod:s"]);
  assert.deepEqual(read("cmd+k s"), ["mod:k", ":s"]);
  assert.deepEqual(read("⇧⇧"), ["shift:", "shift:"]);
  assert.deepEqual(read("Shift Shift"), ["shift:", "shift:"]);
  assert.deepEqual(read("cmd shift u"), ["mod+shift:u"]);
  assert.equal(read("docker run"), null);
  assert.equal(read("⇧K S"), null);
  assert.equal(read("⌘K ⌘S ⌘D"), null);
  assert.equal(parseKeyText("⌘K ⌘S"), null);
});

test("shortcutRowHits: 1 つのキーで探すと、それを含む 2 回押すキーも出し、合った回にだけ印を付ける。2 回押すキーで探すとちょうど同じものだけ", () => {
  const keyMarks = (query: string, label: string) => shortcutRowHits(query, "key")(rowOf("-", [label]))?.keys ?? null;
  assert.deepEqual(keyMarks("⌘K", "⌘K ⌘S"), [[[0, 2]]]);
  assert.deepEqual(keyMarks("⌘K", "⌘J ⌘K"), [[[3, 5]]]);
  assert.deepEqual(keyMarks("S", "⌘K S"), [[[3, 4]]]);
  assert.deepEqual(keyMarks("⇧", "⇧⇧"), [[[0, 2]]]);
  assert.deepEqual(keyMarks("⌘K ⌘S", "⌘K ⌘S"), [[[0, 5]]]);
  assert.equal(keyMarks("⌘K ⌘S", "⌘K ⌘D"), null);
  assert.equal(keyMarks("⌘K ⌘S", "⌘K"), null);
  assert.equal(keyMarks("⇧⇧", "⇧⌘K"), null);
  assert.deepEqual(keyMarks("shift shift", "⇧⇧"), [[[0, 2]]]);
});
