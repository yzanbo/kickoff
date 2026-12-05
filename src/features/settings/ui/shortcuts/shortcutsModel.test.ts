import assert from "node:assert/strict";
import { test } from "vitest";
import { digitKeys, fixedKey, localKey, type Command, type KeyEntry } from "@/foundation/ui/commands";
import { chipsOf, parseKeyText, rowOf, shortcutGroups } from "./shortcutsModel";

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

test("shortcutGroups: まとまりの順に、layout の並びで出し、変えられないキーはまとまりの下に寄せる", () => {
  const groups = shortcutGroups(entries, {}, "", true);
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

test("chipsOf: 1〜9 をまとめて持つ項目は、修飾キーの組ごとに 1 つのチップ", () => {
  const projectN = entries.at(7) as KeyEntry;
  const chips = chipsOf(projectN, [...digitKeys("ctrl"), ...digitKeys("alt+mod")], true);
  assert.deepEqual(chips.map((c) => c.label), ["⌃1〜⌃9", "⌥⌘1〜⌥⌘9"]);
  assert.equal(chips.at(1)?.keys.length, 9);
  assert.deepEqual(chipsOf(localKey({ id: "x.n", title: "n", keys: digitKeys(""), digits: true, where: "欄" }), digitKeys(""), true).map((c) => c.label), ["1〜9"]);
});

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

test("shortcutGroups の絞り込み: 名前・効く場所・まとまりの名前を含む行と、そのキーを持つ行", () => {
  const ids = (query: string) => shortcutGroups(entries, {}, query, true).flatMap((g) => g.rows.map((r) => r.entry.id));
  assert.deepEqual(ids("送る"), ["composer.send", "composer.sendLater"]);
  assert.deepEqual(ids("⌘K"), ["palette.open"]);
  assert.deepEqual(ids("cmd t"), ["chat.new"]);
  // 修飾キーの順によらない。⇧⌘Enter を探しても ⌘Enter は出さない
  assert.deepEqual(ids("⌘⇧Enter"), ["composer.sendLater"]);
  assert.deepEqual(ids("enter"), ["composer.send"]);
  // 修飾キーだけなら、その修飾キーを含むキーの行
  assert.deepEqual(ids("⌃"), ["sidebar.projectN"]);
  assert.deepEqual(ids("⌃3"), ["sidebar.projectN"]);
  // まとまりの名前
  assert.deepEqual(ids("チャット欄"), ["composer.send", "composer.sendLater", "composer.newline"]);
  assert.deepEqual(ids("どこにもない"), []);
});
