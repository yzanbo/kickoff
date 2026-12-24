import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { reviewSnapshot } from "./reviewSnapshot";

test("仕様レビューの記録: タスクのフォルダの .md の中身と HTML の仕様書の中身で変わる（更新の時刻・レビューのファイル・控え・ほかの種類のファイルでは変わらない）", async () => {
  const taskDir = tempDir();
  fs.writeFileSync(path.join(taskDir, "仕様.md"), "a");
  fs.mkdirSync(path.join(taskDir, "資料"));
  fs.writeFileSync(path.join(taskDir, "資料", "メモ.md"), "m");
  const spec = () => reviewSnapshot({ side: "spec", taskDir, workDir: null });
  const first = await spec();
  assert.notEqual(first, null);
  // 同じ中身を書き戻しただけ・比べないファイルを書いただけなら同じ
  fs.writeFileSync(path.join(taskDir, "仕様.md"), "a");
  fs.writeFileSync(path.join(taskDir, "仕様レビュー.md"), "指摘");
  fs.writeFileSync(path.join(taskDir, "レビュー 2.md"), "古い名前の指摘");
  for (const dir of ["仕様レビュー", "実装後レビュー"]) {
    fs.mkdirSync(path.join(taskDir, dir));
    fs.writeFileSync(path.join(taskDir, dir, `${dir} 1 回目.md`), "指摘");
    fs.writeFileSync(path.join(taskDir, dir, "メモ.md"), "指摘のメモ");
  }
  // Finder などで作った、濁点を分けた名前（NFD）のフォルダも除く
  const nfd = path.join(taskDir, "..", `${path.basename(taskDir)}-nfd`);
  fs.mkdirSync(path.join(nfd, "仕様レビュー".normalize("NFD")), { recursive: true });
  fs.writeFileSync(path.join(nfd, "仕様.md"), "a");
  const before = await reviewSnapshot({ side: "spec", taskDir: nfd, workDir: null });
  fs.writeFileSync(path.join(nfd, "仕様レビュー", "メモ.md"), "指摘のメモ");
  assert.equal(await reviewSnapshot({ side: "spec", taskDir: nfd, workDir: null }), before);
  fs.writeFileSync(path.join(taskDir, ".kickoff-task.json"), "{}");
  fs.writeFileSync(path.join(taskDir, "図.drawio"), "<mxfile/>");
  assert.equal(await spec(), first);
  // 中の .md を直すと変わる（下のフォルダのものも）
  fs.writeFileSync(path.join(taskDir, "資料", "メモ.md"), "m2");
  assert.notEqual(await spec(), first);
  // 設計書はレビューで見るので、直すと変わる
  const beforeDesign = await spec();
  fs.mkdirSync(path.join(taskDir, "設計"));
  fs.writeFileSync(path.join(taskDir, "設計", "設計.md"), "d");
  assert.notEqual(await spec(), beforeDesign);
  // HTML の仕様書は直下のものだけ（ほかの HTML は画面案などで、仕様ではない）
  const beforeHtml = await spec();
  fs.writeFileSync(path.join(taskDir, "画面案.html"), "<p>");
  fs.writeFileSync(path.join(taskDir, "資料", "前の名前 仕様書.html"), "<p>");
  assert.equal(await spec(), beforeHtml);
  fs.writeFileSync(path.join(taskDir, "前の名前 仕様書.html"), "<p>1");
  const withHtml = await spec();
  assert.notEqual(withHtml, beforeHtml);
  fs.writeFileSync(path.join(taskDir, "前の名前 仕様書.html"), "<p>2");
  assert.notEqual(await spec(), withHtml);
  // フォルダがなければ比べられない
  assert.equal(await reviewSnapshot({ side: "spec", taskDir: path.join(taskDir, "ない"), workDir: null }), null);
});

test("実装後レビューの記録: .md に加えて作業場所の Git（HEAD とまだコミットしていない変更の中身）で変わる。Git でない・作業場所がなければ比べられない", async () => {
  const taskDir = tempDir();
  fs.writeFileSync(path.join(taskDir, "仕様.md"), "a");
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  const impl = () => reviewSnapshot({ side: "impl", taskDir, workDir: dir });
  const first = await impl();
  assert.notEqual(first, null);
  assert.equal(await impl(), first);
  // まだコミットしていない変更は、さらに直しても見分ける
  fs.writeFileSync(path.join(dir, "a.txt"), "b\n");
  const changed = await impl();
  assert.notEqual(changed, first);
  fs.writeFileSync(path.join(dir, "a.txt"), "c\n");
  const again = await impl();
  assert.notEqual(again, changed);
  // コミットすると HEAD が変わる
  git("commit", "-qam", "c");
  assert.notEqual(await impl(), again);
  const committed = await impl();
  // 作業場所の中のレビューのファイルと控えは比べない（ノートのフォルダが作業場所の中にあるとき）
  fs.writeFileSync(path.join(dir, "実装後レビュー 2.md"), "指摘");
  const reviews = path.join(dir, "notes", "タスク", "0001_a", "実装後レビュー");
  fs.mkdirSync(reviews, { recursive: true });
  fs.writeFileSync(path.join(reviews, "画面.png"), "p");
  fs.writeFileSync(path.join(dir, ".kickoff-task.json"), "{}");
  assert.equal(await impl(), committed);
  assert.equal(await reviewSnapshot({ side: "impl", taskDir, workDir: null }), null);
  assert.equal(await reviewSnapshot({ side: "impl", taskDir, workDir: tempDir() }), null);
});
