import assert from "node:assert/strict";
import { test } from "vitest";
import { digitKeys, EVERYWHERE, fixedKey, localKey, type Command, type KeyEntry, type KeyOverrides } from "@/foundation/ui/commands";
import { importPlanOf, isDefaultAfter, readShortcutsFile, shortcutsFileText, type ReadRow } from "./shortcutFileModel";

const command = (id: string, title: string, keys?: string | string[]): Command => ({ id, title, keys, run: () => {} });

/** 一覧に出る項目（layout.ts の id を使う） */
const entries: KeyEntry[] = [
  command("palette.open", "検索・移動", "mod+k"),
  command("settings.open", "設定", "mod+,"),
  command("chat.new", "新しいチャット", ["mod+n", "mod+t"]),
  localKey({ id: "composer.send", title: "送る", keys: "Enter", where: "チャット欄" }),
  fixedKey({ id: "composer.newline", title: "改行", keys: "shift+Enter", where: "文を書く欄" }),
  localKey({ id: "snippets.save", title: "定型文を保存", keys: "mod+Enter", where: "定型文の編集欄", required: true }),
  { ...command("sidebar.projectN", "n 番目のプロジェクト", digitKeys("ctrl")), digits: true },
  fixedKey({ id: "app.quit", title: "Kickoff を終了", keys: "mod+q", where: EVERYWHERE, owner: "アプリのメニュー", reserved: true }),
];

/** ファイルの行（読んだ形） */
const row = (id: string | null, keys: string[] | null, title: string | null = null): ReadRow => ({ id, title, keys });

/** 読み込んだあとのキー（変わる行の after を、いまのキーに重ねる） */
const applied = (overrides: KeyOverrides, rows: ReadRow[]) => Object.fromEntries(importPlanOf(rows, entries, overrides, true).changes.map((c) => [c.entry.id, c.after]));

test("shortcutsFileText: 既定から変えた行だけを設定の欄の並びで書き出す（外したキーも。変えられないキー・既定と同じ順違いは入れない）", () => {
  const overrides = { "chat.new": ["shift+mod+y"], "palette.open": [], "composer.newline": ["mod+Enter"], "settings.open": ["mod+,"], "sidebar.projectN": digitKeys("alt") };
  const file = JSON.parse(shortcutsFileText(entries, overrides, "2026-12-06T01:00:00.000Z"));
  assert.deepEqual(file, {
    format: "kickoff-shortcuts",
    version: 1,
    exported_at: "2026-12-06T01:00:00.000Z",
    shortcuts: [
      { id: "palette.open", title: "検索・移動", keys: [] },
      { id: "chat.new", title: "新しいチャット", keys: ["shift+mod+y"] },
      { id: "sidebar.projectN", title: "n 番目のプロジェクト", keys: digitKeys("alt") },
    ],
  });
  assert.ok(shortcutsFileText(entries, {}, "x").endsWith("\n"));
});

test("readShortcutsFile: JSON でない・ほかのファイル・新しい形は読まない。行の形が違えば id・keys を null にする", () => {
  assert.deepEqual(readShortcutsFile("{"), { ok: false, error: "JSON のファイルとして読めません。" });
  assert.equal(readShortcutsFile(JSON.stringify({ format: "other", shortcuts: [] })).ok, false);
  assert.equal(readShortcutsFile(JSON.stringify([1, 2])).ok, false);
  const newer = readShortcutsFile(JSON.stringify({ format: "kickoff-shortcuts", version: 2, shortcuts: [] }));
  assert.match(newer.ok ? "" : newer.error, /新しい Kickoff で書き出した/);
  const read = readShortcutsFile(JSON.stringify({ format: "kickoff-shortcuts", version: 1, shortcuts: [{ id: "chat.new", title: "新しいチャット", keys: ["mod+n"] }, { id: 3, keys: "mod+n" }, "x"] }));
  assert.deepEqual(read, { ok: true, rows: [row("chat.new", ["mod+n"], "新しいチャット"), row(null, null), row(null, null)] });
  // 書き出したファイルはそのまま読める
  const exported = readShortcutsFile(shortcutsFileText(entries, { "chat.new": ["shift+mod+y"] }, "x"));
  assert.deepEqual(exported, { ok: true, rows: [row("chat.new", ["shift+mod+y"], "新しいチャット")] });
});

test("importPlanOf: 書き出した元と同じキーにする（ファイルにない操作は既定に戻す）。変わらない行は出さない", () => {
  const source = { "chat.new": ["shift+mod+y"], "palette.open": [] };
  const read = readShortcutsFile(shortcutsFileText(entries, source, "x"));
  assert.ok(read.ok);
  // 読み込む先は送るのキーを変えていた
  const plan = importPlanOf(read.rows, entries, { "composer.send": ["mod+Enter"], "chat.new": ["shift+mod+y"] }, true);
  assert.deepEqual(
    plan.changes.map((c) => [c.entry.id, c.before, c.after, isDefaultAfter(c)]),
    [
      ["palette.open", ["mod+k"], [], false],
      ["composer.send", ["mod+Enter"], ["Enter"], true],
    ],
  );
  assert.deepEqual(plan.skipped, []);
});

test("importPlanOf: ない操作・変えられないキー・読めない書き方・1〜9 がそろわない・外せないキー・形の違う行・同じ操作の 2 行目は飛ばす", () => {
  const plan = importPlanOf(
    [
      row("x.gone", ["mod+j"], "前の Kickoff の操作"),
      row("composer.newline", ["mod+Enter"]),
      row("chat.new", ["mod+shift+shift+y"]),
      row("sidebar.projectN", ["alt+code:Digit1"]),
      row("snippets.save", []),
      row(null, null),
      row("settings.open", ["mod+j"]),
      row("settings.open", ["mod+l"]),
    ],
    entries,
    {},
    true,
  );
  assert.deepEqual(
    plan.skipped.map((s) => [s.label, s.where, s.keys, s.reason]),
    [
      ["前の Kickoff の操作", null, "⌘J", "この Kickoff にはない操作です"],
      ["改行", "文を書く欄", "⌘Enter", "変えられないキーです"],
      ["新しいチャット", "どこでも", "mod+shift+shift+y", "読めないキーの書き方があります"],
      ["n 番目のプロジェクト", "どこでも", "⌥1", "1〜9 のキーがそろっていません"],
      ["定型文を保存", "定型文の編集欄", "なし", "閉じる・やめる・決めるのキーは、全部は外せません"],
      ["（名前のない行）", null, "なし", "行の形が違います"],
      ["設定", "どこでも", "⌘L", "同じ操作の行が前にあります"],
    ],
  );
  assert.deepEqual(
    plan.changes.map((c) => [c.entry.id, c.after]),
    [["settings.open", ["mod+j"]]],
  );
});

test("importPlanOf: 断るキー・読み込んだあとのキーでぶつかる行は飛ばし、その操作は既定に戻す（戻した既定とぶつかる行も続けて飛ばす）", () => {
  // アプリのメニューのキーは付けられない
  const reserved = importPlanOf([row("chat.new", ["mod+q"])], entries, {}, true);
  assert.match(reserved.skipped.at(0)?.reason ?? "", /⌘Q は.*Kickoff を終了.*付けられません/);
  assert.deepEqual(reserved.changes, []);

  // ファイルにない新しいチャットの既定の ⌘N とぶつかる。いま変えている検索・移動は既定に戻る
  const clash = importPlanOf([row("palette.open", ["mod+n"])], entries, { "palette.open": ["mod+j"] }, true);
  assert.deepEqual(
    clash.skipped.map((s) => [s.label, s.reason]),
    [["検索・移動", "⌘N は「新しいチャット」で使っています"]],
  );
  assert.deepEqual(
    clash.changes.map((c) => [c.entry.id, c.after]),
    [["palette.open", ["mod+k"]]],
  );

  // 検索・移動の ⌘K を新しいチャットへ移した書き出し。検索・移動の行が読めないと既定の ⌘K に戻り、新しいチャットの行もぶつかる
  const cascade = importPlanOf([row("chat.new", ["mod+k"]), row("palette.open", ["mod+q"])], entries, {}, true);
  assert.deepEqual(
    cascade.skipped.map((s) => s.label),
    ["新しいチャット", "検索・移動"],
  );
  assert.equal(cascade.skipped.at(0)?.reason, "⌘K は「検索・移動」で使っています");
  assert.deepEqual(cascade.changes, []);
  // 移した先と元の両方の行があれば、そのまま読み込める
  assert.deepEqual(applied({}, [row("chat.new", ["mod+k"]), row("palette.open", ["mod+j"])]), { "palette.open": ["mod+j"], "chat.new": ["mod+k"] });
});

test("2 回押すキー: 内部の書き方のまま書き出し・読み込み、付けられない 2 回押すキーの行は読み込まない", () => {
  const overrides = { "palette.open": ["mod+k mod+p", "shift shift"] };
  const text = shortcutsFileText(entries, overrides, "x");
  assert.deepEqual(JSON.parse(text).shortcuts, [{ id: "palette.open", title: "検索・移動", keys: ["mod+k mod+p", "shift shift"] }]);
  const read = readShortcutsFile(text);
  assert.ok(read.ok);
  assert.deepEqual(applied({}, read.rows), { "palette.open": ["mod+k mod+p", "shift shift"] });
  // その場所だけで効く操作の 2 回押すキー・1 つ目に修飾キーのない 2 つ続けるキーは読み込めない
  const plan = importPlanOf([row("composer.send", ["shift shift"]), row("settings.open", ["g g"])], entries, {}, true);
  assert.deepEqual(plan.changes, []);
  assert.equal(plan.skipped.length, 2);
});
