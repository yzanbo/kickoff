import assert from "node:assert/strict";
import { test } from "vitest";
import { makeProviderStatus } from "@shared/ai/testing";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import type { GitWorktree } from "@shared/foundation/workplace";
import { makeTaskDetail, makeTaskReview } from "@shared/tasks/testing";
import type { ImplWorkplaceResolution } from "@shared/tasks/workplace";
import {
  awayFromBusy,
  branchAskProviderOf,
  chatMoveOf,
  chatStateTextOf,
  placeChoiceOf,
  placeKindOf,
  placeOf,
  placedAt,
  reviewedWorkplaceOf,
  startButtonLabel,
  startChatsOf,
  startPlanOf,
  startTaskWorktreeOf,
  targetOf,
  taskBranchName,
  taskWorktreeLabel,
  taskWorktreeOf,
  type PlaceChoice,
  type PlaceOption,
} from "./taskStartModel";

const at = (minute: number) => `2026-12-01T00:${String(minute).padStart(2, "0")}:00Z`;

test("頼む先: 直につないだ・アーカイブしていないチャットを最後に動いた順に並べ、既定はいちばん最近のもの（なければ新しいチャット）", () => {
  const older = makeChat(1, { task: makeChatTask(7), active_at: at(1) });
  const newer = makeChat(2, { task: makeChatTask(7), active_at: at(5) });
  const inherited = makeChat(3, { task: makeChatTask(7, "inherited"), active_at: at(9) });
  const file = makeChat(4, { task: makeChatTask(7, "file"), active_at: at(9) });
  const archived = makeChat(5, { task: makeChatTask(7), active_at: at(9), archived_at: at(9) });
  const chats = startChatsOf([older, inherited, newer, file, archived]);
  assert.deepEqual(
    chats.map((c) => c.id),
    [2, 1],
  );
  assert.equal(targetOf(null, chats), 2);
  assert.equal(targetOf(1, chats), 1);
  assert.equal(targetOf("new", chats), "new");
  // 選んだチャットが外れた（外した・アーカイブした）ら既定へ
  assert.equal(targetOf(9, chats), 2);
  assert.equal(targetOf(null, []), "new");
});

test("作業場所: 選ばせるのは「実行する」で Git の作業場所があるときだけ。既定は新しいワークツリー（ワークツリーにいるチャットはいまのまま）、移せないチャットはいまのままだけ", () => {
  const main = { worktree_path: null };
  const inWorktree = { worktree_path: "/wt/a" };
  assert.equal(placeChoiceOf("spec_review", true, main, null), null);
  assert.equal(placeChoiceOf("spec_fix", true, null, null), null);
  assert.equal(placeChoiceOf("continue", true, main, null), null);
  assert.equal(placeChoiceOf("review", true, main, null), null);
  assert.equal(placeChoiceOf("execute", false, null, null), null);
  const row = { note: null, blocked: null, worktreePath: null };
  const current: PlaceOption = { ...row, place: "current", label: "いまのまま" };
  const fresh: PlaceChoice = { options: [{ ...row, place: "new_worktree", label: "新しいワークツリー" }, current], initial: "new_worktree" };
  assert.deepEqual(placeChoiceOf("execute", true, null, null), fresh);
  assert.deepEqual(placeChoiceOf("execute", true, main, null), fresh);
  assert.deepEqual(placeChoiceOf("execute", true, inWorktree, null), { ...fresh, initial: "current" });
  const busy = placeChoiceOf("execute", true, main, "作業中は作業場所を変えられません");
  assert.deepEqual(busy, { options: [{ ...fresh.options[0], blocked: "作業中は作業場所を変えられません" }, current], initial: "current" });

  assert.equal(placeOf("new_worktree", null), "current");
  assert.equal(placeOf("new_worktree", busy), "current");
  assert.equal(placeOf(null, fresh), "new_worktree");
  assert.equal(placeOf("current", fresh), "current");
  // ほかの選び方の値（レビューの実行したワークツリー）を覚えていたら既定
  assert.equal(placeOf("task_worktree", fresh), "new_worktree");
});

test("作業場所: 移す予約がもうあるチャットは、いまのまま（移った先で動く）だけを選べ、移す先を添える。前の実装がその移す先なら、記録が変わる注意は出さない", () => {
  const move = { chat_id: 3, label: "ワークツリー（task/0007）", worktree_path: "/wt/run" };
  assert.equal(chatMoveOf([move], 3), move);
  assert.equal(chatMoveOf([move], null), null);
  assert.equal(placedAt({ worktree_path: null }, move).worktree_path, "/wt/run");
  const main = { worktree_path: null };
  const blocked = "作業場所を移す予約がもうあります";
  const impl = { path: "/wt/run", branch: "task/0007" };
  assert.deepEqual(placeChoiceOf("execute", true, main, null, impl, move), {
    options: [
      { place: "new_worktree", label: "新しいワークツリー", note: null, blocked, worktreePath: null },
      { place: "current", label: "いまのまま", note: "予約の移動先: ワークツリー（task/0007）", blocked: null, worktreePath: null },
    ],
    initial: "current",
  });
  const elsewhere = placeChoiceOf("execute", true, main, null, { path: "/wt/other", branch: null }, move);
  assert.match(elsewhere?.options.at(-1)?.note ?? "", /^予約の移動先: .*。前の実装がない場所で始まり/);
});

test("作業場所: いまの場所が作業中で、設定が「新しいワークツリーで始める」なら、選べるときだけ新しいワークツリーを初めに選ぶ", () => {
  const inWorktree = placeChoiceOf("execute", true, { worktree_path: "/wt/a" }, null)!;
  assert.equal(awayFromBusy(inWorktree, null).initial, "new_worktree");
  // 前に実装したワークツリーがある・新しいワークツリーを選べない
  assert.equal(awayFromBusy(inWorktree, { path: "/wt/a", branch: null }).initial, "current");
  assert.equal(awayFromBusy(placeChoiceOf("execute", true, { worktree_path: "/wt/a" }, "移せません")!, null).initial, "current");
});

test("ブランチの初めの名前は番号入りで、ワークツリーが使っていれば後ろに番号を足す", () => {
  assert.equal(taskBranchName(63, ["main", null]), "task/0063");
  assert.equal(taskBranchName(63, ["main", "task/0063"]), "task/0063-2");
  assert.equal(taskBranchName(63, ["task/0063", "task/0063-2"]), "task/0063-3");
  assert.equal(taskBranchName(12345, []), "task/12345");
  assert.equal(taskBranchName(63, ["feature/0063"], "feature/"), "feature/0063-2");
  assert.equal(taskBranchName(63, ["0063"], null), "0063-2");
});

test("ブランチの名前を聞く AI: 頼む先のチャットの AI、新しいチャットならプロジェクトの AI。コアが ask できると返したものだけ（状態をまだ読んでいなければ null）", () => {
  const statuses = [makeProviderStatus("claude", { capabilities: ["ask"] }), makeProviderStatus("codex", { capabilities: ["ask", "fork"] }), makeProviderStatus("copilot")];
  assert.equal(branchAskProviderOf(makeChat(1, { provider: "codex" }), "claude", statuses), "codex");
  assert.equal(branchAskProviderOf(null, "claude", statuses), "claude");
  // 試験の設定がなく本物でない AI（コアの capabilities に ask がない）・状態のない AI・まだ読んでいない
  assert.equal(branchAskProviderOf(null, "copilot", statuses), null);
  assert.equal(branchAskProviderOf(null, "gemini", statuses), null);
  assert.equal(branchAskProviderOf(null, "claude", undefined), null);
  assert.equal(branchAskProviderOf(null, undefined, statuses), null);
});

const MADE = { branch: "task/0001", base: { kind: "branch", ref: "refs/heads/main" } } as const;

test("始める手順: 新しいチャット・いまあるチャット（新しいワークツリーへ移すなら、作るもの）。頼む文が空・作るものが決まっていないなら始められない", () => {
  assert.deepEqual(startPlanOf("new", "current", MADE, "  調べて  "), { kind: "new_chat", text: "調べて", newWorktree: null, worktreePath: null });
  assert.deepEqual(startPlanOf("new", "new_worktree", MADE, "実行して"), { kind: "new_chat", text: "実行して", newWorktree: MADE, worktreePath: null });
  assert.deepEqual(startPlanOf(3, "new_worktree", MADE, "実行して"), { kind: "existing", chatId: 3, text: "実行して", newWorktree: MADE, worktreePath: null });
  assert.deepEqual(startPlanOf(3, "current", null, "続けて"), { kind: "existing", chatId: 3, text: "続けて", newWorktree: null, worktreePath: null });
  assert.equal(startPlanOf(3, "current", MADE, "   "), null);
  assert.equal(startPlanOf("new", "new_worktree", null, "実行して"), null);
  assert.equal(startButtonLabel(false), "始める");
  assert.equal(startButtonLabel(true), "送信待ちに入れる");
  assert.equal(startButtonLabel(true, true), "予約する");
  assert.equal(startButtonLabel(false, true), "始める");
});

test("頼む先の行: 自動の再開待ちのチャットは、状態の文の代わりに「自動の再開待ち」", () => {
  assert.equal(chatStateTextOf(makeChat(1, { failure_handling: "awaiting_resume" }), "完了"), "自動の再開待ち");
  assert.equal(chatStateTextOf(makeChat(1, { failure_handling: "acknowledged" }), "完了"), "完了");
  assert.equal(chatStateTextOf(makeChat(1), "作業中"), "作業中");
});

test("作業場所の選び方: 実装後レビュー修正中の［続ける］（文は continue）は、直すボタンと同じくレビューした作業場所を選ばせる。ほかは押したボタンの種類のまま", () => {
  assert.equal(placeKindOf("impl_review_fixing", "continue"), "review_fix");
  assert.equal(placeKindOf("implementing", "continue"), "continue");
  assert.equal(placeKindOf("impl_waiting", "execute"), "execute");
  assert.equal(placeKindOf("spec_review_fixing", "spec_fix"), "spec_fix");
});

const worktree = (path: string, patch: Partial<GitWorktree> = {}): GitWorktree => ({
  path,
  root: path,
  branch: "task/0095",
  head: "abc",
  main: false,
  locked: false,
  prunable: false,
  folder_missing: false,
  ...patch,
});

test("実行したワークツリー: 直につないだチャットのうちワークツリーで動いたいちばん最近のもの（アーカイブも）。もうない・選べないなら null", () => {
  const direct = makeChatTask(95, "direct");
  // ID の大きい方が古く動いた（並びは最後に動いた時刻で）
  const older = makeChat(9, { worktree_path: "/wt/old", task: direct, active_at: "2026-12-01T00:00:00Z" });
  const ran = makeChat(2, { worktree_path: "/wt/run", task: direct, archived_at: "2026-12-03T00:00:00Z", active_at: "2026-12-02T00:00:00Z" });
  const onMain = makeChat(3, { worktree_path: null, task: direct, active_at: "2026-12-05T00:00:00Z" });
  const inherited = makeChat(4, { worktree_path: "/wt/child", task: makeChatTask(95, "inherited"), active_at: "2026-12-06T00:00:00Z" });
  const list = [worktree("/", { main: true }), worktree("/wt/old"), worktree("/wt/run")];
  assert.equal(taskWorktreeOf([older, ran, onMain, inherited], list)?.path, "/wt/run");
  // いちばん最近のワークツリーがもうない（古いものへは戻らない）・片付けられる・一覧をまだ読んでいない
  assert.equal(taskWorktreeOf([older, ran], [worktree("/wt/old")]), null);
  assert.equal(taskWorktreeOf([ran], [worktree("/wt/run", { prunable: true })]), null);
  assert.equal(taskWorktreeOf([ran], undefined), null);
  assert.equal(taskWorktreeOf([onMain], list), null);
  assert.equal(taskWorktreeLabel(worktree("/wt/run")), "run · task/0095");
});

test("レビューの作業場所: review は impl_workplace で固定するため placeChoiceOf は null。review_fix は実行・レビュー済みワークツリーを選ばせる", () => {
  const wt = worktree("/wt/run");
  assert.equal(placeChoiceOf("review", true, null, null, wt), null);
  const choice = placeChoiceOf("review_fix", true, null, null, wt);
  assert.deepEqual(choice, {
    options: [
      { place: "task_worktree", label: "実行したチャットのワークツリー", note: "run · task/0095", blocked: null, worktreePath: "/wt/run" },
      { place: "current", label: "本体", note: "実行した変更が見えないことがあります", blocked: null, worktreePath: null },
    ],
    initial: "task_worktree",
  });
  // いまあるチャット・実行したワークツリーがない（Git がないときも）なら選ばせない
  assert.equal(placeChoiceOf("review_fix", true, { worktree_path: null }, null, wt), null);
  assert.equal(placeChoiceOf("review_fix", false, null, null, null), null);
  assert.equal(placeOf(null, choice), "task_worktree");
  assert.equal(placeOf("current", choice), "current");
  assert.equal(placeOf("new_worktree", choice), "task_worktree");
  // 新しいチャットは実行したワークツリーのフォルダで、本体を選べばフォルダなし
  assert.deepEqual(startPlanOf("new", "task_worktree", null, " 見て ", choice), { kind: "new_chat", text: "見て", newWorktree: null, worktreePath: "/wt/run" });
  assert.deepEqual(startPlanOf("new", "current", null, "見て", choice), { kind: "new_chat", text: "見て", newWorktree: null, worktreePath: null });
});

test("reviewedWorkplaceOf: 最新完了レビューの作業場所（読み込み中・ワークツリー・本体・利用不可・不明）を見分ける", () => {
  const wt = worktree("/wt/a", { branch: "task/0001-a" });
  const gone = worktree("/wt/gone", { prunable: true });
  assert.deepEqual(reviewedWorkplaceOf([], [wt]), { kind: "unknown" });
  assert.deepEqual(reviewedWorkplaceOf([makeTaskReview(1, { workplace_kind: null })], [wt]), { kind: "unknown" });
  assert.deepEqual(reviewedWorkplaceOf([makeTaskReview(1, { workplace_kind: "main" })], [wt]), { kind: "main" });
  assert.deepEqual(reviewedWorkplaceOf([makeTaskReview(1, { workplace_kind: "worktree", worktree_path: "/wt/a" })], undefined), { kind: "loading" });
  assert.deepEqual(reviewedWorkplaceOf([makeTaskReview(1, { workplace_kind: "worktree", worktree_path: "/wt/a" })], [wt]), { kind: "worktree", worktree: wt });
  assert.deepEqual(reviewedWorkplaceOf([makeTaskReview(1, { workplace_kind: "worktree", worktree_path: "/wt/gone" })], [wt, gone]), { kind: "unavailable", missingPath: "/wt/gone" });

  // review_fix で本体レビュー済みのときは、古い実行ワークツリーへ戻さず本体（null）を保つ
  const directWtChat = makeChat(10, { worktree_path: "/wt/a", task: makeChatTask(1, "direct") });
  const reviewed = (patch: Parameters<typeof makeTaskReview>[1]) => makeTaskDetail(1, { reviews: [makeTaskReview(1, patch)], chats: [directWtChat] });
  assert.equal(startTaskWorktreeOf("review_fix", reviewed({ workplace_kind: "main" }), [wt]), null);
  assert.equal(startTaskWorktreeOf("review_fix", reviewed({ workplace_kind: "worktree", worktree_path: "/wt/a" }), [wt])?.path, "/wt/a");
  assert.equal(startTaskWorktreeOf("review_fix", reviewed({ workplace_kind: null }), [wt])?.path, "/wt/a");
});

test("前に実装したワークツリー: 実行するでは、記録した使えるワークツリーだけ（推した場所・本体・見つからないものは使わない）。画面の一覧を読む前でも分かる", () => {
  const impl = { kind: "worktree", worktree_path: "/wt/a", branch: "task/0001-a", recorded: true } as const;
  const of = (impl_workplace: ImplWorkplaceResolution) => startTaskWorktreeOf("execute", makeTaskDetail(1, { impl_workplace }), undefined);
  assert.deepEqual(of(impl), { path: "/wt/a", branch: "task/0001-a" });
  assert.equal(of({ ...impl, recorded: false }), null);
  assert.equal(of({ kind: "main", recorded: true }), null);
  assert.equal(of({ kind: "unavailable", reason: "missing_worktree", worktree_path: "/wt/a", recorded: true }), null);
  // ほかの頼み方（仕様側・続ける）は作業場所を選ばせないので引かない
  assert.equal(startTaskWorktreeOf("continue", makeTaskDetail(1, { impl_workplace: impl }), undefined), null);
});

test("［実行する］の作業場所: 前に実装したワークツリーを初めに選ぶ。もうそこにいるチャットはいまのまま、移せないチャットは理由を見せていまのままだけ", () => {
  const impl = { path: "/wt/run", branch: "task/0095" };
  const block = "作業中は作業場所を変えられません";
  const summary = (chat: { worktree_path: string | null } | null, moveBlock: string | null) => {
    const choice = placeChoiceOf("execute", true, chat, moveBlock, impl)!;
    // 既定は、いつも選べる行
    assert.equal(choice.options.find((o) => o.place === choice.initial)?.blocked, null);
    return { initial: choice.initial, rows: choice.options.map((o) => `${o.place}${o.blocked === null ? "" : "（選べない）"}`) };
  };
  const all = { initial: "task_worktree", rows: ["task_worktree", "new_worktree", "current"] };
  assert.deepEqual(summary(null, null), all);
  assert.deepEqual(summary({ worktree_path: null }, null), all);
  assert.deepEqual(summary({ worktree_path: "/wt/other" }, null), all);
  assert.deepEqual(summary({ worktree_path: "/wt/run" }, null), { initial: "current", rows: ["new_worktree", "current"] });
  assert.deepEqual(summary({ worktree_path: "/wt/run" }, block), { initial: "current", rows: ["new_worktree（選べない）", "current"] });
  assert.deepEqual(summary({ worktree_path: null }, block), { initial: "current", rows: ["task_worktree（選べない）", "new_worktree（選べない）", "current"] });

  const blocked = placeChoiceOf("execute", true, { worktree_path: null }, block, impl)!;
  assert.deepEqual(blocked.options[0], { place: "task_worktree", label: "前に実装したワークツリー", note: "run · task/0095", blocked: block, worktreePath: "/wt/run" });
  assert.equal(blocked.options[2]?.note, "前の実装がない場所で始まり、実装した作業場所の記録もそこに変わります");
  // 移せるチャット・もうそこにいるチャットの「いまのまま」には、何も添えない
  assert.equal(placeChoiceOf("execute", true, null, null, impl)?.options[2]?.note, null);
  assert.equal(placeChoiceOf("execute", true, { worktree_path: "/wt/run" }, block, impl)?.options[1]?.note, null);

  // 選べば、そのワークツリーのフォルダで始める（いまあるチャットは移してから）
  const choice = placeChoiceOf("execute", true, { worktree_path: null }, null, impl);
  assert.deepEqual(startPlanOf(3, "task_worktree", null, "実行して", choice), { kind: "existing", chatId: 3, text: "実行して", newWorktree: null, worktreePath: "/wt/run" });
  assert.deepEqual(startPlanOf("new", "task_worktree", null, "実行して", choice), { kind: "new_chat", text: "実行して", newWorktree: null, worktreePath: "/wt/run" });
});
