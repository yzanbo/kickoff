import assert from "node:assert/strict";
import { test } from "vitest";
import { canImportInto, firstImportedFile, foldersShowingImported, importConflictQuestion, importDropEffect, importFailureLines, importSummary } from "./noteImportModel";

test("canImportInto・importDropEffect: 隠しフォルダの中へは落とせない。⌥ なら写す（運んできた側が移すのを許さないときも写すの印）", () => {
  assert.equal(canImportInto(""), true);
  assert.equal(canImportInto("資料/議事録"), true);
  assert.equal(canImportInto(".git"), false);
  assert.equal(canImportInto("資料/.隠し/中"), false);
  assert.equal(importDropEffect(true, "all"), "copy");
  assert.equal(importDropEffect(false, "all"), "move");
  assert.equal(importDropEffect(false, "copyMove"), "move");
  assert.equal(importDropEffect(false, "uninitialized"), "move");
  // 運んできた側が写すだけを許すなら、写すの印（落とせなくしない）
  assert.equal(importDropEffect(false, "copy"), "copy");
  assert.equal(importDropEffect(false, "copyLink"), "copy");
});

test("importConflictQuestion: 1 つなら題に名前、いくつもなら名前を並べ（10 個まで）、移す / 写すで言い分ける", () => {
  const one = importConflictQuestion(["a.png"], false);
  assert.equal(one.title, "「a.png」はもうあります");
  assert.match(one.message, /^両方残すと、入れるほうに「名前 2」/);
  assert.match(one.message, /Kickoff のゴミ箱に入ります（3 日は戻せます）/);
  const many = importConflictQuestion(Array.from({ length: 12 }, (_, i) => `${i}.txt`), true);
  assert.equal(many.title, "同じ名前が 12 件あります");
  assert.match(many.message, /^・0\.txt\n/);
  assert.match(many.message, /・9\.txt\nほか 2 件\n\n両方残すと、写すほうに/);
  assert.doesNotMatch(many.message, /10\.txt/);
});

test("importSummary: いくつも入れたら件数、元を消せなかった数・「.」で始まる名前で入れなかった数を足す。1 つだけ入れたなら知らせない", () => {
  const file = { path: "a.png", dir: false };
  assert.equal(importSummary({ imported: [file], skipped: [] }, false, 0), null);
  assert.equal(importSummary({ imported: [file, file, file], skipped: [] }, false, 0), "3 件をノートに入れました。");
  assert.equal(importSummary({ imported: [file, file], skipped: ["/x/.env"] }, true, 0), "2 件をノートに写しました。「.」で始まる名前の 1 件は入れませんでした。");
  assert.equal(importSummary({ imported: [file], skipped: [] }, false, 1), "元を消せなかったので、写しました（元はそのまま残っています）。");
  assert.equal(importSummary({ imported: [file, file], skipped: [] }, false, 1), "2 件をノートに入れました。元を消せなかったので、1 件は写しました（元はそのまま残っています）。");
  assert.equal(importSummary({ imported: [], skipped: ["/x/.env", "/x/.git"] }, false, 0), "「.」で始まる名前の 2 件は入れませんでした。");
});

test("入れたあと: 開くのは最初のファイル（フォルダは開かない）、見せるのは入れた先の親と入れたフォルダ。入れられなかったものは名前と理由", () => {
  const imported = [
    { path: "資料/束", dir: true },
    { path: "資料/束2/a.md", dir: false },
    { path: "資料/b.png", dir: false },
  ];
  assert.equal(firstImportedFile(imported), "資料/束2/a.md");
  assert.equal(firstImportedFile([{ path: "束", dir: true }]), null);
  assert.deepEqual(foldersShowingImported(imported), ["資料", "資料/束", "資料/束2"]);
  assert.deepEqual(importFailureLines([{ source: "/Volumes/USB/写真.png", message: "permission denied" }]), ["写真.png: permission denied"]);
});
