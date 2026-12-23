import assert from "node:assert/strict";
import { test } from "vitest";
import { finishedText, lossText, plannedText, remoteAnswerText, type FinishOutcome } from "./report";

const base: FinishOutcome = { branch: "feat-x", branchKept: false, changes: 0, merged: null, unmerged: 0, trashId: null, folderInTrash: false, docker: "none", remote: null, chats: 0, handover_failed: 0 };

test("lossText: 取り込んでいないコミットとコミットしていない変更（GitHub でマージ済みならコミットは数えない）", () => {
  assert.equal(lossText({ ...base, unmerged: 2, changes: 3 }), "取り込んでいないコミット 2 個・変更 3 ファイル");
  assert.equal(lossText({ ...base, unmerged: 2, merged: { via: "github", pr: 12 } }), null);
  assert.equal(lossText(base), null);
  // 数えられなかったものは、ないことにしない
  assert.equal(lossText({ ...base, unmerged: null, changes: null }), "取り込んでいないコミット（数は分かりません）・変更（数は分かりません）");
});

test("finishedText: 取り込み済みで失うものがなければ、どこで取り込んだかを書く", () => {
  assert.equal(finishedText({ ...base, merged: { via: "github", pr: 12 } }), "取り込み済み（GitHub の PR #12）のワークツリー（ブランチ feat-x）を片付けました。");
  assert.equal(finishedText({ ...base, merged: { via: "local", into: "main" } }), "取り込み済み（ローカル（main））のワークツリー（ブランチ feat-x）を片付けました。");
});

test("finishedText: 失うものがあれば、ゴミ箱に入れたことと戻せることをはっきり書く。裏で続ける Docker・リモートと、チャットも", () => {
  const text = finishedText({ ...base, unmerged: 2, changes: 3, trashId: "t", docker: "removed", remote: "origin/feat-x", chats: 1 });
  // フォルダがすでになかったとき（入れたのは失うコミットの控えだけ）
  assert.match(text, /取り込んでいないコミット 2 個・変更 3 ファイルをゴミ箱に入れて消しました。\nブランチは、3 日間は Kickoff のゴミ箱から戻せます（フォルダは戻りません）。/);
  assert.match(finishedText({ ...base, branch: null, unmerged: 2, trashId: "t" }), /\nコミットは、3 日間は Kickoff のゴミ箱から新しいブランチとして戻せます（フォルダは戻りません）。/);
  assert.match(text, /Docker のコンテナとデータ（ボリューム）も裏で消します（戻せません）/);
  assert.match(text, /GitHub 側のブランチ（origin\/feat-x）も裏で消します/);
  assert.match(text, /チャット 1 件は、次から本体で動きます/);
  assert.match(finishedText({ ...base, docker: "kept_shared" }), /共有しているので、Docker のデータは消さずに残しました/);
});

test("plannedText: 予約したときの確かめの文", () => {
  assert.equal(plannedText({ ...base, merged: { via: "github", pr: 3 } }), "ブランチ feat-x は取り込み済み（GitHub の PR #3）です。失うものはありません。");
  assert.match(plannedText({ ...base, changes: 1 }), /まだ本体に取り込まれていません。変更 1 ファイルはゴミ箱に入れてから消し/);
});

test("finishedText: フォルダごとゴミ箱に入れたら、失うものがなくても、変更・無視しているファイルごと戻せることを書く", () => {
  assert.equal(
    finishedText({ ...base, merged: { via: "github", pr: 12 }, trashId: "t", folderInTrash: true }),
    "取り込み済み（GitHub の PR #12）のワークツリー（ブランチ feat-x）を片付けました。\nフォルダは、コミットしていない変更・無視しているファイル（.env など）ごと、3 日間は Kickoff のゴミ箱から戻せます。",
  );
  assert.match(finishedText({ ...base, trashId: "t", folderInTrash: true }), /（失うものはありませんでした）。\nフォルダは、/);
});

test("remoteAnswerText: 消さなかったときは、触っていないことと理由を書く。消すときは、消さない追いかけ先だけを添える", () => {
  assert.equal(remoteAnswerText({ kind: "not_asked" }), "GitHub 側のブランチには触っていません。");
  assert.equal(remoteAnswerText({ kind: "branch_kept" }), "GitHub 側のブランチには触っていません（手元のブランチを消せなかったため）。");
  assert.equal(remoteAnswerText({ kind: "checked", verdict: { kind: "none" }, crossed: null }), "GitHub 側のブランチには触っていません（リモートが GitHub のものと分からないので、確かめられませんでした）。");
  assert.equal(remoteAnswerText({ kind: "checked", verdict: { kind: "not_merged" }, crossed: null }), "GitHub 側のブランチには触っていません（PR がマージされていないので、消せません）。");
  const deletable = { kind: "deletable", tip: "a", pr: 3 } as const;
  assert.equal(remoteAnswerText({ kind: "checked", verdict: deletable, crossed: null }), null);
  assert.equal(remoteAnswerText({ kind: "checked", verdict: deletable, crossed: "origin/develop" }), "追いかけ先は「origin/develop」です。名前が違うので、「origin/develop」は消しません。");
});
