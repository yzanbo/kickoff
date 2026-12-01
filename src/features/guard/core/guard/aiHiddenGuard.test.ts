import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { resolveCallPaths } from "./scope";
import { evaluateAiHiddenAccess, expandBraces } from "./aiHiddenGuard";

/** ノートの親フォルダ（root）の下に、ふつうのノート（notes/p）と AI に見せないノート（_ai-hidden/p）を置き、作業場所（repo）はその外 */
function place() {
  const root = tempDir({ real: true });
  const hidden = path.join(root, "_ai-hidden");
  fs.mkdirSync(path.join(hidden, "p"), { recursive: true });
  fs.writeFileSync(path.join(hidden, "p", "鍵.md"), "x");
  fs.mkdirSync(path.join(root, "p"), { recursive: true });
  fs.writeFileSync(path.join(root, "p", "メモ.md"), "x");
  const repo = tempDir({ real: true });
  // 守りはパスを作業フォルダで解いた呼び出しを受ける（gate と同じ）
  const judge = (name: string, input: Record<string, unknown>, cwd = repo) => evaluateAiHiddenAccess([hidden], resolveCallPaths({ name, input, cwd })).kind;
  return { root, hidden, repo, judge };
}

test("evaluateAiHiddenAccess: ファイルのツールが中を指せば、読む・書く・編集のどれも断る。ふつうのノートは断らない", () => {
  const { root, hidden, repo, judge } = place();
  for (const name of ["Read", "Write", "Edit", "MultiEdit"]) assert.equal(judge(name, { file_path: path.join(hidden, "p", "鍵.md") }), "deny", name);
  assert.equal(judge("NotebookEdit", { notebook_path: path.join(hidden, "p", "x.ipynb") }), "deny");
  // フォルダそのもの・まだないファイルも
  assert.equal(judge("Read", { file_path: hidden }), "deny");
  assert.equal(judge("Write", { file_path: path.join(hidden, "新しい.md") }), "deny");
  // 相対パス・..（作業フォルダで解く）
  assert.equal(judge("Read", { file_path: path.relative(repo, path.join(hidden, "p", "鍵.md")) }), "deny");
  assert.equal(judge("Read", { file_path: path.join(root, "p", "..", "_ai-hidden", "p", "鍵.md") }), "deny");
  // ふつうのノート・名前が似ているだけのフォルダは通す
  assert.equal(judge("Read", { file_path: path.join(root, "p", "メモ.md") }), "pass");
  assert.equal(judge("Read", { file_path: `${hidden}-2/a.md` }), "pass");
  assert.equal(judge("Read", { file_path: path.join(repo, "_ai-hidden", "a.md") }), "pass");
});

test("evaluateAiHiddenAccess: リンク（実体が中）と ~ を解いて比べる", () => {
  const { hidden, repo, judge } = place();
  fs.symlinkSync(path.join(hidden, "p"), path.join(repo, "link"));
  assert.equal(judge("Read", { file_path: path.join(repo, "link", "鍵.md") }), "deny");
  assert.equal(judge("Bash", { command: "cat link/鍵.md" }), "deny");
  // ホームの下にあるときは ~ で書いても同じ
  const home = os.homedir();
  const underHome = path.join(home, "kickoff-ai-hidden-test-never-created", "_ai-hidden");
  assert.equal(evaluateAiHiddenAccess([underHome], resolveCallPaths({ name: "Read", input: { file_path: "~/kickoff-ai-hidden-test-never-created/_ai-hidden/a.md" }, cwd: repo })).kind, "deny");
  assert.equal(evaluateAiHiddenAccess([underHome], { name: "Bash", input: { command: "cat ~/kickoff-ai-hidden-test-never-created/_ai-hidden/a.md" }, cwd: repo }).kind, "deny");
  assert.equal(evaluateAiHiddenAccess([underHome], { name: "Bash", input: { command: 'cat "$HOME/kickoff-ai-hidden-test-never-created/_ai-hidden/a.md"' }, cwd: repo }).kind, "deny");
});

test("evaluateAiHiddenAccess: Grep・Glob は探す場所が中か上のフォルダなら断る（探す場所を省けば作業フォルダ）", () => {
  const { root, hidden, repo, judge } = place();
  assert.equal(judge("Grep", { pattern: "x", path: path.join(hidden, "p") }), "deny");
  assert.equal(judge("Grep", { pattern: "x", path: root }), "deny");
  assert.equal(judge("Grep", { pattern: "x", path: "/" }), "deny");
  assert.equal(judge("Glob", { pattern: "**/*.md", path: path.dirname(root) }), "deny");
  // 作業フォルダが上のフォルダなら、探す場所を省いても断る
  assert.equal(judge("Grep", { pattern: "x" }, root), "deny");
  // Glob の pattern に絶対パス・.. を書いたもの
  assert.equal(judge("Glob", { pattern: `${root}/**/*.md` }), "deny");
  assert.equal(judge("Glob", { pattern: `${hidden}/*/*.md` }), "deny");
  assert.equal(judge("Glob", { pattern: `${path.relative(repo, root)}/**` }), "deny");
  // ふつうのノート・作業フォルダの中は通す
  assert.equal(judge("Grep", { pattern: "x", path: path.join(root, "p") }), "pass");
  assert.equal(judge("Glob", { pattern: "**/*.ts" }), "pass");
  assert.equal(judge("Glob", { pattern: `${root}/p/*.md` }), "pass");
});

test("evaluateAiHiddenAccess: Bash はコマンドの語・リダイレクト・書いたパスが中を指せば断る（kickoff-trash・cd の後・glob・{a,b}・引用符・sh -c も）", () => {
  const { root, hidden, repo, judge } = place();
  const rel = path.relative(repo, hidden);
  for (const command of [
    `cat ${hidden}/p/鍵.md`,
    `cat '${hidden}/p/鍵.md'`,
    `kickoff-trash ${hidden}/p/鍵.md`,
    `mv ${root}/p/メモ.md ${hidden}/p/`,
    `cat ${rel}/p/鍵.md`,
    `cd ${root} && cat _ai-hidden/p/鍵.md`,
    `cd ${root}; ls _ai-hidden`,
    `cat ${root}/_ai-*/p/*.md`,
    `cat ${root}/*/p/鍵.md`,
    `cat ${root}/**/鍵.md`,
    `cat ${root}/{p,_ai-hidden}/鍵.md`,
    `wc -l < ${rel}/p/鍵.md`,
    `echo x > ${hidden}/p/new.md`,
    `sh -c 'cat ${rel}/p/鍵.md'`,
    `echo $(cat ${hidden}/p/鍵.md)`,
    `rg --file=${hidden}/p/鍵.md .`,
    // glob が場所そのものに当たる（ls は中の一覧を出す）
    `ls ${root}/*`,
  ]) {
    assert.equal(judge("Bash", { command }), "deny", command);
  }
  // ふつうのノート・名前を探すだけの文・上のフォルダの一覧は通す（再帰で読むのは砂場が止める）
  for (const command of [`cat ${root}/p/メモ.md`, 'grep -rn "_ai-hidden" src', `ls ${root}`, "npm test", `cat ${hidden}-2/a.md`]) {
    assert.equal(judge("Bash", { command }), "pass", command);
  }
});

test("evaluateAiHiddenAccess: 読ませない場所がなければ何も断らない", () => {
  assert.equal(evaluateAiHiddenAccess([], { name: "Read", input: { file_path: "/a" }, cwd: "/" }).kind, "pass");
});

test("expandBraces: {a,b} を開く（入れ子・いくつも・コンマのない {} はそのまま）", () => {
  assert.deepEqual(expandBraces("/x/{a,b}/c"), ["/x/a/c", "/x/b/c"]);
  assert.deepEqual(expandBraces("{a,b}{c,d}").sort(), ["ac", "ad", "bc", "bd"]);
  assert.deepEqual(expandBraces("a{b}c"), ["a{b}c"]);
});

test("evaluateAiHiddenAccess: 引用符で囲んだリダイレクトの先は空白を含むパスも 1 つとして解く（データのフォルダは Application Support の下）", () => {
  const base = path.join(tempDir({ real: true }), "App Support");
  const hidden = path.join(base, "_ai-hidden");
  fs.mkdirSync(path.join(hidden, "p"), { recursive: true });
  const judge = (command: string) => evaluateAiHiddenAccess([hidden], resolveCallPaths({ name: "Bash", input: { command }, cwd: path.dirname(base) })).kind;
  assert.equal(judge(`wc -l < "App Support/_ai-hidden/p/鍵.md"`), "deny");
  assert.equal(judge(`echo x > 'App Support/_ai-hidden/p/new.md'`), "deny");
  assert.equal(judge(`echo x > "App Support/メモ.md"`), "pass");
});
