// AI に渡すタスクの GitHub 紐づけの行（状態とブランチ・取れないとき・理由を添えるか・題名の長さ）
import assert from "node:assert/strict";
import { test } from "vitest";
import { makeGitHubItemSummary } from "@shared/github/testing";
import { makeTaskGitHubLink } from "@shared/tasks/testing";
import { githubLinkLine, githubLinkLines, githubStateText } from "./aiGitHubText";

const offline = "GitHub につながりませんでした。ネットワークを確かめてください";
const missing = "GitHub で見つからないか、このアカウントでは見られません";

test("githubStateText: 状態の名前と、PR ならブランチの元 → マージ先（フォークの元は持ち主つき）。Issue は状態だけ", () => {
  assert.equal(githubStateText(makeGitHubItemSummary(42)), "開いている・feat/x → main");
  assert.equal(githubStateText(makeGitHubItemSummary(42, { is_draft: true, head_owner: "fork" })), "下書き・fork:feat/x → main");
  assert.equal(githubStateText(makeGitHubItemSummary(42, { state: "merged" })), "マージ済み・feat/x → main");
  const issue = makeGitHubItemSummary(7, { kind: "issue", state: "closed", state_reason: "not_planned", head_ref: null, base_ref: null, head_owner: null });
  assert.equal(githubStateText(issue), "やらないことにして閉じた");
});

test("githubLinkLine: ID・種類・リポジトリ・番号・題名と状態。理由は reasons のときだけで、文脈の文はいま聞けなくても変えない", () => {
  const link = makeTaskGitHubLink(12, { repo: "owner/app", number: 42 });
  const fresh = { id: 12, item: makeGitHubItemSummary(42, { title: "ログイン画面の\n入力チェックを直す", head_ref: "feat/login-check" }), problem: null };
  const line = "ID 12 PR owner/app#42「ログイン画面の 入力チェックを直す」: 開いている・feat/login-check → main";
  assert.equal(githubLinkLine(link, fresh, { reasons: true }), line);
  // いま聞けない: 文脈は同じ文（送るたびに添え直さない）・read_task は最後に確認したものと理由
  assert.equal(githubLinkLine(link, { ...fresh, problem: offline }, { reasons: false }), line);
  assert.equal(githubLinkLine(link, { ...fresh, problem: offline }, { reasons: true }), `${line}（最後に確認した状態。${offline}）`);
  // 取れない: 文脈は決まった文だけ
  const gone = { id: 12, item: null, problem: missing };
  assert.equal(githubLinkLine(link, gone, { reasons: false }), "ID 12 PR owner/app#42: 状態を取れません");
  assert.equal(githubLinkLine(link, gone, { reasons: true }), `ID 12 PR owner/app#42: 状態を取れません（${missing}）`);
  // 聞いていない
  assert.equal(githubLinkLine(link, undefined, { reasons: true }), "ID 12 PR owner/app#42");
});

test("githubLinkLine: 題名は 80 文字まで（絵文字の途中で切らない）。githubLinkLines は紐づけがなければ空で、状態は紐づけの ID で引く", () => {
  const long = `${"あ".repeat(78)}😀😀😀`;
  const line = githubLinkLine(makeTaskGitHubLink(1), { id: 1, item: makeGitHubItemSummary(1, { title: long }), problem: null }, { reasons: false });
  assert.ok(line.includes(`「${"あ".repeat(78)}😀…」`), line);

  assert.deepEqual(githubLinkLines([], [], { reasons: false }), []);
  const links = [makeTaskGitHubLink(1), makeTaskGitHubLink(2, { kind: "issue", url: "https://github.com/owner/repo/issues/2" })];
  assert.deepEqual(githubLinkLines(links, [{ id: 2, item: null, problem: missing }], { reasons: false }), ["- GitHub:", "  - ID 1 PR owner/repo#1", "  - ID 2 Issue owner/repo#2: 状態を取れません"]);
});
