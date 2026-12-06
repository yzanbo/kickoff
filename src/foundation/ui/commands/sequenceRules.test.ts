import assert from "node:assert/strict";
import { test } from "vitest";
import { digitKeys, EVERYWHERE, fixedKey, localKey, type Command, type KeyEntry } from "./index";
import { judgeKeys, type KeyVerdict } from "./keyRules";

const command = (id: string, title: string, keys?: string | string[], extra: Partial<Command> = {}): Command => ({ id, title, keys, run: () => {}, ...extra });

const palette = command("palette.open", "検索・移動", "mod+k");
const sidebar = command("sidebar.toggle", "サイドバーの開閉", "mod+b");
const saveNote = command("note.save", "メモを保存", "mod+k mod+s");
const projectN = command("sidebar.projectN", "n 番目のプロジェクト", digitKeys("ctrl"), { digits: true });
const run = localKey({ id: "database.run", title: "流す", keys: "mod+j", where: "SQL の入力欄" });
const menuClose = localKey({ id: "menu.close", title: "メニューを閉じる", keys: "Escape", where: "メニュー", required: true });
const zoomIn = fixedKey({ id: "app.zoomIn", title: "拡大", keys: "mod+=", where: EVERYWHERE, owner: "アプリのメニュー" });
const quit = fixedKey({ id: "app.quit", title: "Kickoff を終了", keys: "mod+q", where: EVERYWHERE, owner: "アプリのメニュー", reserved: true });

const entries: KeyEntry[] = [palette, sidebar, saveNote, projectN, run, menuClose, zoomIn, quit];
const judge = (entry: Command | ReturnType<typeof localKey>, keys: string[]): KeyVerdict => judgeKeys(entry, keys, entries, {}, true);
const reasonOf = (verdict: KeyVerdict) => (verdict.kind === "refuse" ? verdict.reason : null);
const notesOf = (verdict: KeyVerdict) => (verdict.kind === "refuse" ? null : verdict.notes);
const clashesOf = (verdict: KeyVerdict) => (verdict.kind === "clash" ? verdict.clashes.map((c) => [c.entry.id, c.keys, c.message]) : []);

test("judgeKeys: 2 回押すキーは、どこでも効く操作で 1〜9 をまとめない操作にだけ付けられる", () => {
  assert.equal(reasonOf(judge(menuClose, ["shift shift"])), "⇧⇧ のような 2 回押すキーは、どこでも効く操作にだけ付けられます（その場所だけで効く操作では、文字の入力とぶつかるため）");
  assert.equal(reasonOf(judge(projectN, ["mod+k mod+1"])), "1〜9 をまとめた操作には、2 回押すキーは付けられません");
  assert.equal(judge(sidebar, ["alt alt"]).kind, "ok");
});

test("judgeKeys: 2 つ続けるキーの 1 つ目は ⌘・⌥・⌃ が要り、文字の入力・入力欄の編集にもならないキー。2 つ目に Esc は使えない。2 つ目は修飾キーなしでよい", () => {
  assert.match(reasonOf(judge(sidebar, ["g g"])) ?? "", /^G G の 1 つ目は、⌘・⌥・⌃ のどれかと一緒に押すキーにしてください/);
  assert.match(reasonOf(judge(sidebar, ["F5 s"])) ?? "", /^F5 S の 1 つ目は/);
  assert.match(reasonOf(judge(sidebar, ["alt+k s"])) ?? "", /^⌥K は文字の入力になる/);
  assert.match(reasonOf(judge(sidebar, ["ctrl+a s"])) ?? "", /^⌃A は入力欄の文字の編集に使う/);
  assert.equal(reasonOf(judge(sidebar, ["mod+e Escape"])), "Esc は 2 つ目を待つのをやめるキーなので、2 つ目には使えません");
  assert.equal(judge(sidebar, ["mod+e s"]).kind, "ok");
  assert.equal(judge(sidebar, ["alt+Enter s"]).kind, "ok");
});

test("judgeKeys: Mac・アプリのメニューが取るキーは、1 つ目にも 2 つ目にも使えない", () => {
  assert.equal(reasonOf(judge(sidebar, ["mod+q s"])), "⌘Q はアプリのメニューの「Kickoff を終了」で使うので、付けられません");
  assert.equal(reasonOf(judge(sidebar, ["mod+e mod+q"])), "⌘Q はアプリのメニューの「Kickoff を終了」で使うので、付けられません");
});

test("judgeKeys: 1 つ目がほかの操作の 1 回押しのキーなら、場所が分かれていても付け替えるかを聞く（逆も）。同じ 2 回押すキーもぶつかる", () => {
  assert.deepEqual(clashesOf(judge(sidebar, ["mod+k mod+d"])), [["palette.open", ["mod+k"], "⌘K は「検索・移動」で使っています（⌘K ⌘D の 1 つ目と同じキーは、一緒に使えません）"]]);
  assert.deepEqual(clashesOf(judge(sidebar, ["mod+j s"])), [["database.run", ["mod+j"], "⌘J は「流す」で使っています（⌘J S の 1 つ目と同じキーは、一緒に使えません）"]]);
  assert.deepEqual(clashesOf(judge(run, ["mod+k"])).at(0), ["note.save", ["mod+k mod+s"], "⌘K ⌘S は「メモを保存」で使っています（1 つ目が ⌘K と同じなので、一緒に使えません）"]);
  assert.deepEqual(clashesOf(judge(sidebar, ["mod+k mod+s"])).at(1)?.slice(0, 2), ["note.save", ["mod+k mod+s"]]);
  // 1 つ目が同じで 2 つ目が違う 2 つ続けるキーどうしは、ぶつからない
  assert.deepEqual(
    clashesOf(judge(sidebar, ["mod+k mod+d"])).map((c) => c.at(0)),
    ["palette.open"],
  );
  // 変えられないキーと同じ 1 つ目は断る
  assert.equal(reasonOf(judge(sidebar, ["mod+= s"])), "⌘= はアプリのメニューの「拡大」で使っていて、変えられません");
});

test("judgeKeys: 修飾キー 2 回は、付けたあとに日本語入力・Mac の音声入力と両方動くことを知らせる", () => {
  assert.deepEqual(notesOf(judge(sidebar, ["shift shift"])), ["⇧⇧ は、日本語入力の切り替えに ⇧ を使っていると、両方が動きます"]);
  assert.deepEqual(notesOf(judge(sidebar, ["mod mod"])), ["⌘⌘ は、Mac の音声入力のショートカットに使っていると、両方が動きます"]);
  assert.deepEqual(notesOf(judge(sidebar, ["ctrl ctrl"])), ["⌃⌃ は、Mac の音声入力のショートカットに使っていると、両方が動きます"]);
  assert.deepEqual(notesOf(judge(sidebar, ["alt alt"])), []);
  // ⌘ のない 1 つ目はターミナルに送る
  assert.deepEqual(notesOf(judge(sidebar, ["ctrl+g mod+s"])), ["⌘ のないキーは、ターミナルの中ではターミナルに送るので効きません"]);
});

test("judgeKeys: 同じ操作の中で、2 つ続けるキーの 1 つ目と 1 回押しのキーを一緒に付けない（1 回押しが動かなくなる）", () => {
  assert.equal(reasonOf(judge(sidebar, ["mod+e", "mod+e s"])), "⌘E と ⌘E S は、1 つ目が同じなので一緒に付けられません（⌘E が動かなくなるため）");
  assert.equal(judge(sidebar, ["mod+e d", "mod+e s"]).kind, "ok");
});
