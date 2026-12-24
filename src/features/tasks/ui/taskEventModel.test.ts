import assert from "node:assert/strict";
import { test } from "vitest";
import { eventText, candidateMoveText } from "./taskEventModel";

test("記録の文: 作った・取り込んだ・名前を変えた", () => {
  assert.equal(eventText({ kind: "created", from_candidate: "サイドバー/思いつき.md" }), "タスク候補の「思いつき」からタスク化した");
  assert.equal(eventText({ kind: "created", from_candidate: null }), "タスクを作った");
  assert.equal(eventText({ kind: "imported", from_backup: true }), "控えから取り込んだ");
  assert.equal(eventText({ kind: "imported", from_backup: false }), "フォルダを取り込んだ");
  assert.equal(eventText({ kind: "renamed", from: "古い", to: "新しい" }), "名前を「古い」から「新しい」に変えた");
});

test("記録の文: 状態と取消の理由は、理由の 1 行目を添える", () => {
  assert.equal(eventText({ kind: "state", from: "spec_writing", to: "impl_waiting", reason: null }), "状態を「仕様作成」から「実装待ち」にした");
  assert.equal(eventText({ kind: "state", from: "implementing", to: "cancelled", reason: "要らなくなった\n詳しくは…" }), "状態を「実装中」から「取消」にした（理由: 要らなくなった）");
  assert.equal(eventText({ kind: "cancel_reason", reason: "別の案にした" }), "取消の理由を直した（理由: 別の案にした）");
});

test("記録の文: チャットのつなぎと確かめの結果", () => {
  assert.equal(eventText({ kind: "chat_linked", chat_id: 1, title: "調べる" }), "チャット「調べる」をつないだ");
  assert.equal(eventText({ kind: "chat_unlinked", chat_id: 1, title: "調べる", moved: false, left_project: false }), "チャット「調べる」を外した");
  assert.equal(eventText({ kind: "chat_unlinked", chat_id: 1, title: "調べる", moved: true, left_project: false }), "チャット「調べる」をほかのタスクへつなぎ替えた");
  assert.equal(eventText({ kind: "chat_unlinked", chat_id: 1, title: "調べる", moved: false, left_project: true }), "チャット「調べる」をほかのプロジェクトへ移したので外れた");
  assert.equal(eventText({ kind: "proposal", proposal_id: 3, proposal: "confirm_steps", result: "accepted" }), "確かめ「実装待ちにする」を押した");
  assert.equal(eventText({ kind: "proposal", proposal_id: 3, proposal: "done", result: "rejected" }), "確かめ「完了にする」をしないにした");
});

test("記録の文: ステップと参考資料（参考資料は欄の行と同じ名前と種類。ステップ・メモは 1 行目だけ）", () => {
  assert.equal(eventText({ kind: "step_added", text: "調べる\n詳しく" }), "ステップ「調べる」を足した");
  assert.equal(eventText({ kind: "step_edited", text: "よく調べる" }), "ステップを「よく調べる」に直した");
  assert.equal(eventText({ kind: "step_removed", text: "作る" }), "ステップ「作る」を消した");
  assert.equal(eventText({ kind: "step_checked", text: "作る", checked: true }), "ステップ「作る」にチェックを入れた");
  assert.equal(eventText({ kind: "step_checked", text: "作る", checked: false }), "ステップ「作る」のチェックを外した");
  assert.equal(eventText({ kind: "steps_reordered" }), "ステップを並べ替えた");
  assert.equal(eventText({ kind: "review_steps_written", count: 3 }), "レビューの観点を書き直した（3 個）");
  assert.equal(eventText({ kind: "viewpoint", change: "added", text: "境界値\n詳しく" }), "観点「境界値」を足した");
  assert.equal(eventText({ kind: "viewpoint", change: "unchecked", text: "境界値" }), "観点「境界値」のチェックを外した");
  // 側のない古い記録は実装後レビュー
  assert.equal(eventText({ kind: "finding_added", title: "漏れ", review_number: 2 }), "実装後レビュー 2 回目で指摘「漏れ」を登録した");
  assert.equal(eventText({ kind: "finding_added", title: "抜け", review_side: "spec", review_number: 1 }), "仕様レビュー 1 回目で指摘「抜け」を登録した");
  // ☑・チップ・答え（答えは 1 行目だけ）と［すべてチェック］
  assert.equal(eventText({ kind: "finding_edit", title: "抜け", change: "unchecked", answer: null }), "レビュー指摘「抜け」の ☑ を外した");
  assert.equal(eventText({ kind: "finding_edit", title: "抜け", change: "needs_human", answer: null }), "レビュー指摘「抜け」を「人の判断が要る」にした");
  assert.equal(eventText({ kind: "finding_edit", title: "抜け", change: "answered", answer: "コードを直す（チャットで）\n2 行目" }), "レビュー指摘「抜け」に答えた（コードを直す（チャットで））");
  assert.equal(eventText({ kind: "findings_checked", count: 3, checked: true }), "直す範囲の未対応 3 件に ☑ を付けた");
  assert.equal(eventText({ kind: "findings_checked", count: 2, checked: false }), "直す範囲の未対応 2 件の ☑ を外した");
  assert.equal(eventText({ kind: "ref_added", ref_kind: "note", target: "_design/画面.md", title: null, project: null }), "参考資料に「画面.md」（ノート）を足した");
  assert.equal(eventText({ kind: "ref_added", ref_kind: "task", target: "12", title: "調べもの", project: null }), "参考資料に「0012 調べもの」（タスク）を足した");
  assert.equal(eventText({ kind: "ref_removed", ref_kind: "chat", target: "3", title: "相談", project: null }), "参考資料から「相談」（チャット）を外した");
  assert.equal(eventText({ kind: "ref_memo", ref_kind: "url", target: "https://example.com/x", title: null, project: null, memo: "見本\n2 行目" }), "参考資料「example.com/x」（URL）のメモを直した（メモ: 見本）");
  assert.equal(eventText({ kind: "ref_memo", ref_kind: "task", target: "12", title: null, project: null, memo: null }), "参考資料「0012」（タスク）のメモを消した");
  // ほかのプロジェクトのタスクは、記録したときのプロジェクトの名前を番号の前に（名前がなければ「ほかのプロジェクトの」）
  assert.equal(eventText({ kind: "ref_added", ref_kind: "task", target: "5:12", title: "向こうの作業", project: "kickoff" }), "参考資料に「kickoff 0012 向こうの作業」（タスク）を足した");
  assert.equal(eventText({ kind: "ref_removed", ref_kind: "task", target: "5:12", title: null, project: null }), "参考資料から「ほかのプロジェクトの 0012」（タスク）を外した");
  assert.equal(
    eventText({ kind: "github_link_added", repo: "owner/repo", link_kind: "pr", number: 42, url: "https://github.com/owner/repo/pull/42" }),
    "GitHub の PR owner/repo#42 を紐づけた",
  );
  assert.equal(
    eventText({ kind: "github_link_removed", repo: "owner/repo", link_kind: "issue", number: 7, url: "https://github.com/owner/repo/issues/7" }),
    "GitHub の Issue owner/repo#7 の紐づけを外した",
  );
});

test("記録の文: 完了待ち（付けた・外した・控えから入れなかった。見つからない相手は番号だけ）", () => {
  const waits = [
    { number: 126, name: "一覧の整理" },
    { number: 9, name: null },
  ];
  assert.equal(eventText({ kind: "waits_added", waits }), "「0126 一覧の整理」・「0009」の完了待ちを付けた");
  assert.equal(eventText({ kind: "waits_removed", waits: waits.slice(0, 1) }), "「0126 一覧の整理」の完了待ちを外した");
  const dropped = [
    { target: 126, reason: "先に入るため", why: "互いに待ち合う形になります" },
    { target: 9, reason: null, why: "自分自身は待てません" },
  ];
  assert.equal(eventText({ kind: "waits_dropped", waits: dropped }), "控えにあった完了待ちを入れなかった（0126: 互いに待ち合う形になります。書いてあった理由: 先に入るため、0009: 自分自身は待てません）");
});

test("記録の文: タスク候補にあったときの記録（入れたときの名前。名前・見出しは変えたものだけ書き、両方なら「、」でつなぐ）", () => {
  assert.equal(eventText({ kind: "candidate_added", path: "設定/通知の音を選べる.md" }), "タスク候補に「通知の音を選べる」を入れた");
  assert.equal(eventText({ kind: "candidate_moved", from: "a.md", to: "b.md" }), "タスク候補で名前を「a」から「b」に変えた");
  assert.equal(eventText({ kind: "candidate_moved", from: "a.md", to: "設定/a.md" }), "タスク候補で見出しを「設定」にした");
  assert.equal(eventText({ kind: "candidate_moved", from: "設定/a.md", to: "a.md" }), "タスク候補で見出し「設定」から外した");
});

test("候補の名前・見出しの変え方: 見出しから見出しへ・両方・どちらも変わらない", () => {
  assert.equal(candidateMoveText("設定/a.md", "画面/サイドバー/a.md"), "見出しを「設定」から「画面/サイドバー」に変えた");
  assert.equal(candidateMoveText("a.md", "設定/b.md"), "名前を「a」から「b」に変え、見出しを「設定」にした");
  assert.equal(candidateMoveText("設定/a.md", "b.md"), "名前を「a」から「b」に変え、見出し「設定」から外した");
  assert.equal(candidateMoveText("設定/a.md", "画面/b.md"), "名前を「a」から「b」に変え、見出しを「設定」から「画面」に変えた");
  // 拡張子の大文字・小文字だけ変えたときなど
  assert.equal(candidateMoveText("a.MD", "a.md"), "動かした");
});

test("記録の文: 片付けは、済んだこと・できなかったこと・残したチャットを 1 行に並べる（途中の言い方をしない）", () => {
  const result = { removed: [{ kind: "worktree" as const, name: "a", branch_deleted: true }], remotes_started: ["a"], dropped: 2, archived: 1, kept_chats: ["調べもの"], failures: [{ kind: "branch" as const, name: "b", reason: "使用中" }] };
  assert.equal(
    eventText({ kind: "closing", to: "done", result }),
    "完了の片付け: 消しました: a（ブランチも）。GitHub 側のブランチを消し始めました: a。チャットを 1 件アーカイブしました。2 件の再開を取り消しました。ブランチ「b」を消せませんでした: 使用中。作業中なので、そのまま残しました: 調べもの",
  );
  assert.equal(eventText({ kind: "closing", to: "cancelled", result: { removed: [], remotes_started: [], dropped: 1, archived: 0, kept_chats: [], failures: [] } }), "取消の片付け: 1 件の再開を取り消しました");
  // 前にできなかったことの残りがなくなっただけの片付け
  assert.equal(eventText({ kind: "closing", to: "done", result: { removed: [], remotes_started: [], dropped: 0, archived: 0, kept_chats: [], failures: [] } }), "完了の片付け: 新しく片付けたものはありません");
});
