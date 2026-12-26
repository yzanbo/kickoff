import { test } from "vitest";
import assert from "node:assert/strict";
import { expiryTitle, purgedText, purgeMessage, remainingLabel, remainingText } from "./trashText";

test("remainingText: 消えるまでの残りを日・時間・分で", () => {
  const now = Date.parse("2026-11-14T00:00:00Z");
  const at = (min: number) => new Date(now + min * 60_000).toISOString();
  assert.equal(remainingText(at(2 * 24 * 60 + 5 * 60 + 30), now), "あと 2 日 5 時間");
  assert.equal(remainingText(at(3 * 24 * 60), now), "あと 3 日");
  assert.equal(remainingText(at(3 * 60 + 10), now), "あと 3 時間");
  assert.equal(remainingText(at(12), now), "あと 12 分");
  assert.equal(remainingText(at(-5), now), "あと 0 分");
});

test("remainingLabel: 消そうとして消せなかったものは、残りの時間の代わりに理由を出す", () => {
  const expires_at = "2026-11-14T00:12:00Z";
  const now = Date.parse("2026-11-14T00:00:00Z");
  assert.equal(remainingLabel({ expires_at, kept_reason: null }, now), "あと 12 分");
  assert.equal(remainingLabel({ expires_at, kept_reason: "referenced" }, now), "まだ消せません（ほかの会話が参照しています）");
});

test("expiryTitle: 消せなかったものは、過ぎた時刻を「に消えます」と言わない", () => {
  const expires_at = "2026-11-14T00:12:00Z";
  const before = Date.parse("2026-11-14T00:00:00Z");
  const after = Date.parse("2026-11-15T00:00:00Z");
  assert.match(expiryTitle({ expires_at, kept_reason: null }, before), /に消えます$/);
  assert.match(expiryTitle({ expires_at, kept_reason: "timeout" }, after), /に消す予定でした。1 時間ごとに試し直します$/);
  assert.match(expiryTitle({ expires_at, kept_reason: "timeout" }, before), /を過ぎたら、1 時間ごとに試し直します$/);
});

test("purgedText: 残したもの・外しただけのものは、消した数に入れずに理由と一緒に知らせる", () => {
  const kept = (reason: "timeout" | "cli_missing") => ({ id: reason, label: reason, reason });
  assert.equal(purgedText({ purged: 1, released: 0, kept: [] }, "a.txt"), "「a.txt」を完全に消しました");
  assert.equal(purgedText({ purged: 0, released: 0, kept: [kept("timeout")] }, "会話"), "「会話」はまだ消せないので、ゴミ箱に残しました（AI の CLI が時間内に答えませんでした）");
  assert.equal(
    purgedText({ purged: 3, released: 1, kept: [kept("timeout"), kept("timeout"), kept("cli_missing")] }),
    "3 件を完全に消しました。3 件はまだ消せないので、ゴミ箱に残しました（AI の CLI が時間内に答えませんでした・AI の CLI が見つかりません）。1 件は使われているので、消さずにゴミ箱から外しました",
  );
  assert.equal(purgedText({ purged: 0, released: 0, kept: [] }), "もうゴミ箱にありませんでした");
});

test("purgeMessage: 元に戻せないことと、入っている種類ごとに一緒に消えるものを 1 回ずつ添える", () => {
  assert.equal(purgeMessage(["file"]), "3 日を待たずに、いますぐ消します。元に戻せません。");
  assert.equal(purgeMessage(["chat", "file", "chat"]), "3 日を待たずに、いますぐ消します。元に戻せません。チャットは会話の記録ごと消えます。");
  assert.match(purgeMessage(["session"]), /ターミナルで開いて続きを話していても、その続きごと消えます/);
  // 先に別の行でゴミ箱に入れた子チャットがあるときだけ、1 文足す
  assert.equal(purgeMessage(["chat"], { nestedChats: 0 }), "3 日を待たずに、いますぐ消します。元に戻せません。チャットは会話の記録ごと消えます。");
  assert.match(purgeMessage(["chat"], { nestedChats: 1 }), /会話の記録ごと消えます。先にゴミ箱に入れた子チャット 1 件も、一緒に消えます。$/);
  assert.match(purgeMessage(["project"]), /プロジェクトのフォルダは消えません/);
  assert.match(purgeMessage(["project"], { projectItems: ["a.txt", "b.txt"] }), /このプロジェクトのもの 2 件も、一緒に消えます。（a\.txt、b\.txt）$/);
  assert.match(purgeMessage(["project"], { projectItems: Array.from({ length: 23 }, (_, i) => `${i}.txt`) }), /19\.txt、ほか 3 件）$/);
  // ワークツリーはフォルダごと入っているので、変更・無視しているファイルも消えることを言う
  assert.match(purgeMessage(["worktree"]), /フォルダは、コミットしていない変更・無視しているファイルごと消えます/);
});
