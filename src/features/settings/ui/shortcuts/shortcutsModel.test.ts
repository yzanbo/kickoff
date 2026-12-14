import assert from "node:assert/strict";
import { test } from "vitest";
import { digitKeys, fixedKey, localKey, type Command, type KeyEntry } from "@/foundation/ui/commands";
import { allShortcutGroups, filterShortcutGroups, globalKeyGroup, globalKeyReportRows, rowOf, shortcutReportRows } from "./shortcutsModel";

const command = (id: string, title: string, keys?: string | string[]): Command => ({ id, title, keys, run: () => {} });

/** 一覧に出る項目（layout.ts の id を使う） */
const entries: KeyEntry[] = [
  command("palette.open", "検索・移動", "mod+k"),
  command("page.find", "ページの中を探す", "mod+f"),
  command("palette.contentSearch", "チャット内の文言の全文検索"),
  command("chat.new", "新しいチャット", ["mod+n", "mod+t"]),
  localKey({ id: "composer.send", title: "送る", keys: "Enter", where: "チャット欄" }),
  fixedKey({ id: "composer.newline", title: "改行", keys: "shift+Enter", where: "文を書く欄" }),
  localKey({ id: "composer.sendLater", title: "「あとで」で送る", keys: "mod+shift+Enter", where: "チャット欄" }),
  { ...command("sidebar.projectN", "n 番目のプロジェクト", digitKeys("ctrl")), digits: true },
  // 一覧の並びにない項目は出さない
  command("x.unknown", "どこにもない"),
];

test("allShortcutGroups: まとまりの順に、layout の並びで出し、変えられないキーはまとまりの下に寄せる", () => {
  const groups = allShortcutGroups(entries, {}, true);
  assert.deepEqual(
    groups.map((g) => [g.label, g.rows.map((r) => r.entry.id)]),
    [
      ["探す・移動", ["palette.open", "page.find", "palette.contentSearch"]],
      ["チャット", ["chat.new"]],
      ["チャット欄", ["composer.send", "composer.sendLater", "composer.newline"]],
      ["プロジェクト・サイドバー", ["sidebar.projectN"]],
    ],
  );
});

test("rowOf: 効く場所（どこでも効くキーは「どこでも」）・チップ・変えたか・変えられるか", () => {
  const send = rowOf(entries.at(4) as KeyEntry, {}, true);
  assert.equal(send.where, "チャット欄");
  assert.deepEqual(send.chips.map((c) => c.label), ["Enter"]);
  assert.equal(send.changed, false);
  const newChat = rowOf(entries.at(3) as KeyEntry, { "chat.new": ["mod+n"] }, true);
  assert.equal(newChat.where, "どこでも");
  assert.deepEqual(newChat.chips.map((c) => c.label), ["⌘N"]);
  assert.equal(newChat.changed, true);
  // 書いた順だけが違うキーは変えていない
  assert.equal(rowOf(entries.at(6) as KeyEntry, { "composer.sendLater": ["shift+mod+Enter"] }, true).changed, false);
  // 変えられないキーは、変えた値を見ず、変えたことにもならない
  const newline = rowOf(entries.at(5) as KeyEntry, { "composer.newline": ["mod+Enter"] }, true);
  assert.deepEqual([newline.changeable, newline.changed, newline.chips.map((c) => c.label)], [false, false, ["⇧Enter"]]);
  // キーを全部外した行はチップなし（画面は「なし」を出す）
  assert.deepEqual(rowOf(entries.at(0) as KeyEntry, { "palette.open": [] }, true).chips, []);
});

test("filterShortcutGroups の絞り込み: 名前・効く場所・まとまりの名前を含む行と、そのキーを持つ行", () => {
  const ids = (query: string) => filterShortcutGroups(allShortcutGroups(entries, {}, true), query).flatMap((g) => g.rows.map((r) => r.row.entry.id));
  assert.deepEqual(ids("送る"), ["composer.send", "composer.sendLater"]);
  assert.deepEqual(ids("⌘K"), ["palette.open"]);
  assert.deepEqual(ids("cmd t"), ["chat.new"]);
  // 修飾キーの順によらない。⇧⌘Enter を探しても ⌘Enter は出さない
  assert.deepEqual(ids("⌘⇧Enter"), ["composer.sendLater"]);
  // キーの名前だけなら、修飾キーによらずそのキーを持つ行
  assert.deepEqual(ids("enter"), ["composer.send", "composer.sendLater", "composer.newline"]);
  // 修飾キーだけなら、その修飾キーを含むキーの行
  assert.deepEqual(ids("⌃"), ["sidebar.projectN"]);
  assert.deepEqual(ids("⌃3"), ["sidebar.projectN"]);
  // まとまりの名前
  assert.deepEqual(ids("チャット欄"), ["composer.send", "composer.sendLater", "composer.newline"]);
  assert.deepEqual(ids("どこにもない"), []);
});

test("shortcutReportRows: 設定の欄と同じ並びで、チップ・1 つずつのキー・変えた行だけ既定のチップを知らせる", () => {
  const rows = shortcutReportRows(entries, { "chat.new": ["mod+n"], "composer.newline": ["mod+Enter"] }, true);
  assert.deepEqual(
    rows.map((r) => [r.group, r.title, r.where, r.keys, r.default_keys, r.changed, r.changeable]),
    [
      ["探す・移動", "検索・移動", "どこでも", ["⌘K"], [], false, true],
      ["探す・移動", "ページの中を探す", "どこでも", ["⌘F"], [], false, true],
      ["探す・移動", "チャット内の文言の全文検索", "どこでも", [], [], false, true],
      ["チャット", "新しいチャット", "どこでも", ["⌘N"], ["⌘N", "⌘T"], true, true],
      ["チャット欄", "送る", "チャット欄", ["Enter"], [], false, true],
      ["チャット欄", "「あとで」で送る", "チャット欄", ["⇧⌘Enter"], [], false, true],
      // 変えられないキーは変えた値を見ない
      ["チャット欄", "改行", "文を書く欄", ["⇧Enter"], [], false, false],
      ["プロジェクト・サイドバー", "n 番目のプロジェクト", "どこでも", ["⌃1〜⌃9"], [], false, true],
    ],
  );
  // 1〜9 をまとめた行は、キーで探せるよう 1 つずつも知らせる
  assert.deepEqual(rows.at(-1)?.each_keys, ["⌃1", "⌃2", "⌃3", "⌃4", "⌃5", "⌃6", "⌃7", "⌃8", "⌃9"]);
});

test("filterShortcutGroups: 文がなければ同じ行を印なしで返し（行を作り直さない）、あれば合う行だけ", () => {
  const all = allShortcutGroups(entries, {}, true);
  const blank = filterShortcutGroups(all, " ", "all", true);
  assert.deepEqual(blank.flatMap((g) => g.rows.map((r) => r.found)), all.flatMap((g) => g.rows.map(() => null)));
  assert.ok(blank.every((g, i) => g.rows.every((r, j) => r.row === all.at(i)?.rows.at(j))));
  assert.deepEqual(
    filterShortcutGroups(all, "送る", "all", true).flatMap((g) => g.rows.map((r) => r.row.entry.id)),
    ["composer.send", "composer.sendLater"],
  );
});

test("filterShortcutGroups の印: 名前・効く場所・まとまりの名前の見つかった所と、合ったキーのチップ", () => {
  const all = allShortcutGroups(entries, {}, true);
  const found = (query: string) => filterShortcutGroups(all, query, "all", true).flatMap((g) => g.rows.map((r) => [r.row.entry.id, g.labelMarks, r.found?.title, r.found?.where, [...(r.found?.chips ?? [])]]));
  assert.deepEqual(found("送る"), [
    ["composer.send", [], [[0, 2]], [], []],
    ["composer.sendLater", [], [[6, 8]], [], []],
  ]);
  // まとまりの名前と効く場所（チャット欄）にも印を付ける
  assert.deepEqual(found("チャット欄").at(0), ["composer.send", [[0, 5]], [], [[0, 5]], []]);
  // キーで合ったら、そのキーのチップだけ（⌘N・⌘T の 2 つ目。修飾キーまで書いたのでチップの文字全部）
  assert.deepEqual(found("cmd t"), [["chat.new", [], [], [], [[1, [[0, 2]]]]]]);
  // キーの名前だけで探したら、チップの中のキーの名前だけ（⌘N の N）
  assert.deepEqual(found("t"), [["chat.new", [], [], [], [[1, [[1, 2]]]]]]);
  // 修飾キーだけで探したら、チップの中のその修飾キーだけ（⇧⌘Enter の ⇧）
  assert.deepEqual(found("⇧").map(([id, , , , chips]) => [id, chips]), [
    ["composer.sendLater", [[0, [[0, 1]]]]],
    ["composer.newline", [[0, [[0, 1]]]]],
  ]);
  // 1〜9 をまとめたチップは、まとめたキーのどれかが合えばチップの文字全部
  assert.deepEqual(found("⌃3"), [["sidebar.projectN", [], [], [], [[0, [[0, 5]]]]]]);
});

test("filterShortcutGroups: 1 文字でも名前とキーの両方で探し、合った所に印を付ける", () => {
  const all = allShortcutGroups(entries, {}, true);
  const found = (query: string) => filterShortcutGroups(all, query, "all", true).flatMap((g) => g.rows.map((r) => [r.row.entry.id, r.found?.title, [...(r.found?.chips ?? [])]]));
  // 「n 番目のプロジェクト」は名前の n、「新しいチャット」は ⌘N のキーで合う
  assert.deepEqual(found("n"), [
    ["chat.new", [], [[0, [[1, 2]]]]],
    ["sidebar.projectN", [[0, 1]], []],
  ]);
});

test("filterShortcutGroups の探す対象: 名前だけ・キーだけに絞り、見ないほうには印を付けない", () => {
  const all = allShortcutGroups(entries, {}, true);
  const found = (query: string, target: "all" | "name" | "key") =>
    filterShortcutGroups(all, query, target, true).flatMap((g) => g.rows.map((r) => [r.row.entry.id, r.found?.title, [...(r.found?.chips ?? [])]]));
  // 名前だけ: 「n 番目のプロジェクト」の n には合い、⌘N のキーには合わない
  assert.deepEqual(found("n", "name"), [["sidebar.projectN", [[0, 1]], []]]);
  // キーだけ: ⌘N には合い、名前の n には合わない（印も付けない）
  assert.deepEqual(found("n", "key"), [["chat.new", [], [[0, [[1, 2]]]]]]);
  // 名前だけでは効く場所・まとまりの名前でも探す
  assert.deepEqual(
    found("チャット欄", "name").map(([id]) => id),
    ["composer.send", "composer.sendLater", "composer.newline"],
  );
  assert.deepEqual(found("チャット欄", "key"), []);
});

/** ほかのアプリの上でも効くキーの行（値は設定の hotkey。null は既定 ⌃⌥⌘R） */
const globalKey = { title: "会議の録音を始める・止める", keyLabels: (s: { hotkey: string | null }) => [s.hotkey ?? "⌃⌥⌘R"], defaultKeyLabels: () => ["⌃⌥⌘R"] };

test("ほかのアプリの上でも効くキー: 名前・まとまりの名前・キーで絞り、設定が届く前はキーでは合わない", () => {
  const all = globalKeyGroup([globalKey], { hotkey: null }, "");
  assert.deepEqual(all?.rows.map((r) => [r.labels, r.found]), [[["⌃⌥⌘R"], null]]);
  assert.deepEqual(globalKeyGroup([globalKey], { hotkey: null }, "録音")?.rows[0]?.found?.title, [[3, 5]]);
  assert.ok(globalKeyGroup([globalKey], { hotkey: null }, "ほかのアプリ")?.labelMarks.length);
  assert.equal(globalKeyGroup([globalKey], { hotkey: null }, "録音", "key"), null);
  assert.ok(globalKeyGroup([globalKey], { hotkey: null }, "⌃⌥⌘R", "key"));
  assert.equal(globalKeyGroup<{ hotkey: string | null }, typeof globalKey>([globalKey], null, "⌃⌥⌘R", "key"), null);
  assert.equal(globalKeyGroup([globalKey], { hotkey: null }, "チャット"), null);
});

test("ほかのアプリの上でも効くキー: AI に知らせる行は、既定から変えたら既定のキーも添える", () => {
  assert.deepEqual(globalKeyReportRows([globalKey], { hotkey: null }), [
    { group: "ほかのアプリの上でも効くキー", title: "会議の録音を始める・止める", where: "ほかのアプリの上でも", keys: ["⌃⌥⌘R"], each_keys: ["⌃⌥⌘R"], default_keys: [], changed: false, changeable: true },
  ]);
  const changed = globalKeyReportRows([globalKey], { hotkey: "⌃⌥⌘M" })[0];
  assert.deepEqual([changed?.keys, changed?.default_keys, changed?.changed], [["⌃⌥⌘M"], ["⌃⌥⌘R"], true]);
});
