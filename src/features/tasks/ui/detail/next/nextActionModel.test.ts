import assert from "node:assert/strict";
import { test } from "vitest";
import { QUEUE_WAIT_REASONS, type ResumeWait } from "@shared/chat/chatLive";
import { isAiTurnState, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import type { SideCounts } from "@shared/tasks/findingHome";
import type { TaskLock, TaskLockKind } from "@shared/tasks/lock";
import type { TaskStall } from "@shared/tasks/stall";
import type { ReviewSide } from "@shared/tasks/reviews";
import { makeTaskDetail, makeTaskReview, makeTaskStep, makeTaskStepList, makeTaskSummary } from "@shared/tasks/testing";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { compactButtonAt, nextActionOf, type NextActionFiles, type NextActionView, type NextButton } from "./nextActionModel";

const NO_COUNTS: SideCounts = { open: 0, total: 0, fixTotal: 0, fixDone: 0, unanswered: 0 };
const NO_FILES: NextActionFiles = { review: null, design: null, spec: null };
const CHAT = { id: 7, name: "実装" };

interface Extra {
  detail?: Partial<TaskDetail>;
  specOpen?: number;
  /** 実装後レビューの欄で数える指摘の数 */
  implTotal?: number;
  files?: NextActionFiles | null;
}

const look = (state: TaskState, task: Partial<TaskSummary> = {}, { detail, specOpen = 0, implTotal = 0, files = NO_FILES }: Extra = {}): NextActionView | null =>
  nextActionOf({
    projectId: 1,
    detail: makeTaskDetail(1, { task: makeTaskSummary(1, { state, ...task }), ...detail }),
    counts: { spec: { ...NO_COUNTS, open: specOpen, total: specOpen }, impl: { ...NO_COUNTS, total: implTotal } },
    files,
  });

const nameOf = (b: NextButton): string => (b.kind === "open_chat" ? `チャット ${b.chatId}` : b.kind === "move" ? b.action.label : b.button.label);
/** 枠を 1 行にする（見出し [バッジ] 文。塗りつぶしは **太字**） */
function lineOf(v: NextActionView | null): string {
  assert.ok(v);
  const buttons = v.buttons.map((b) => (b.primary ? `**${nameOf(b)}**` : nameOf(b))).join("・");
  return [v.tone, `${v.title} [${v.badge}]`, ...(v.text === null ? [] : [v.text]), ...(v.progress === null ? [] : [v.progress]), buttons].join(" | ");
}

const done = (side: ReviewSide) => makeTaskReview(1, { side, status: "completed" });
const lockOf = (kind: TaskLockKind): TaskLock => ({ kind, chat_id: CHAT.id, chat_name: CHAT.name, has_queue: kind === "queued" });
const resume = (wait: ResumeWait, request_queued = false): TaskStall => ({ kind: "resume", chat: CHAT, wait, request_queued });

test("人の番: 状態ごとの文とボタン（塗りつぶしは右端に 1 つ。次へ進める先がほかにもあれば左に並べる）", () => {
  const lines = (["spec_writing", "spec_review_fixed", "design_checking", "impl_waiting", "impl_review_waiting", "impl_review_fixed", "done_checking"] as const).map((s) =>
    lineOf(look(s, {}, { files: { ...NO_FILES, design: "_design/design.md" } })),
  );
  assert.deepEqual(lines, [
    "both | 仕様を決める [一緒に考える] | 決まったら、レビューを頼みます。 | **仕様レビュー開始**",
    "human | 仕様修正後の進め方を選ぶ [操作待ち] | 仕様の修正が終わりました。実行するか、設計や再レビューを頼みます。 | 再レビュー・設計を頼む・**実行する**",
    "human | 設計書を確かめる [操作待ち] | 設計書を読み、よければ実行します。 | **実行する**",
    "human | 実装を始める [操作待ち] | 仕様が決まりました。実行するか、先に設計を頼みます。 | 設計を頼む・**実行する**",
    "human | 実装後レビューを頼む [操作待ち] | 実装が終わりました。 | **実装後レビューを頼む**",
    "human | 指摘の修正後の進め方を選ぶ [操作待ち] | 指摘の修正が終わりました。もう一度レビューを頼むか、完了確認へ進めます。 | 完了確認にする・**実装後レビューを頼む**",
    "human | 結果を確かめて完了にする [操作待ち] | ",
  ]);
  assert.deepEqual(
    TASK_STATES.filter((s) => look(s)?.closing),
    ["done_checking"],
  );
});

test("完了・取消には枠を出さない", () => {
  assert.equal(look("done"), null);
  assert.equal(look("cancelled"), null);
});

test("レビュー確認: 直す範囲に未対応があれば直すボタン（実装後は仕様レビューの残りの数も）、なければ次へ進むボタン", () => {
  const files = { ...NO_FILES, review: "_impl-reviews/impl-review-2.md" };
  const open = { fix_scope_open_count: 5, total_findings_count: 6 };
  assert.equal(lineOf(look("spec_review_checking", open, { files })), "human | 仕様レビューの指摘を選ぶ [操作待ち] | 指摘を読み、直すものにチェックを付けます。 | 未対応 5 件 | **仕様修正開始**");
  const impl = look("impl_review_checking", open, { files, specOpen: 2 });
  assert.equal(lineOf(impl), "human | 実装後レビューの指摘を選ぶ [操作待ち] | 指摘を読み、直すものにチェックを付けます。 | 未対応 5 件（うち仕様レビューの残り 2 件） | **実装後レビュー指摘を直す**");
  assert.deepEqual(impl?.links, [{ label: "実装後レビュー 2 回目", path: "_impl-reviews/impl-review-2.md" }]);
  // 仕様レビュー確認で実装側だけが残っていても、直す範囲は仕様側だけなので 0 件
  assert.equal(
    lineOf(look("spec_review_checking", { open_findings_count: 3 }, { files, detail: { reviews: [done("spec")] } })),
    "human | 仕様レビューの結果を確かめる [操作待ち] | 直す指摘はありません。実装へ進めます。 | **実装待ちにする**",
  );
  assert.equal(lineOf(look("impl_review_checking", {}, { implTotal: 1 })), "human | 実装後レビューの結果を確かめる [操作待ち] | 直す指摘はありません。完了確認へ進めます。 | **完了確認にする**");
});

test("レビュー確認: 記録がなくファイルだけなら言い切らず、何もなければ進むボタンを目立たせない（一覧を読み終わるまでは「まだありません」を出さない）", () => {
  assert.equal(
    lineOf(look("impl_review_checking", {}, { files: { ...NO_FILES, review: "_impl-reviews/impl-review-1.md" } })),
    "human | 実装後レビューの結果を確かめる [操作待ち] | レビューのファイルを読み、問題がなければ進めます。 | **完了確認にする**",
  );
  assert.equal(
    lineOf(look("spec_review_checking")),
    "human | 仕様レビューの結果を確かめる [操作待ち] | レビューのファイル（「_仕様レビュー」の中）も指摘も、まだありません。 | 実装待ちにする",
  );
  // 跡はその側のものだけを見る（仕様レビューの記録があっても、実装後レビューをしたとは言わない）
  assert.equal(look("impl_review_checking", { review_completed_count: 1 }, { detail: { reviews: [done("spec")] }, specOpen: 1 })?.text, "レビューのファイル（「_実装後レビュー」の中）も指摘も、まだありません。");
  assert.equal(lineOf(look("spec_review_checking", {}, { files: null })), "human | 仕様レビューの結果を確かめる [操作待ち] | 登録された指摘は、まだありません。 | 実装待ちにする");
});

test("設計確認: 設計書と仕様書を開くリンク。設計書がまだなければそう伝える（一覧を読み終わるまでは出さない）", () => {
  assert.deepEqual(look("design_checking", {}, { files: { review: null, design: "_design/design.md", spec: "一覧.md" } })?.links, [
    { label: "design.md", path: "_design/design.md" },
    { label: "一覧.md", path: "一覧.md" },
  ]);
  assert.equal(look("design_checking")?.text, "設計書（「_設計」の中の .md か .html）がまだありません。");
  assert.equal(look("design_checking", {}, { files: null })?.text, "設計書を読み、よければ実行します。");
  // ほかの状態にはリンクを出さない
  assert.deepEqual(look("impl_waiting", {}, { files: { review: null, design: "_design/design.md", spec: "一覧.md" } })?.links, []);
});

test("AI の作業中: 見出しは作業の名前で、文はいまのステップが分かるときだけ。ボタンは作業中のチャットを開くだけ（「続ける」は出さない）", () => {
  const lock = lockOf("busy");
  const list = makeTaskStepList(1);
  const steps = [makeTaskStep(1, "準備", { checked_at: "2026-12-01T00:00:00Z" }), makeTaskStep(2, "欄に分ける\n詳しい手順は枠に出さない"), makeTaskStep(3, "確かめる")];
  const lines = [
    look("spec_reviewing", { lock, steps_checked: 2, steps_total: 4 }),
    look("spec_review_fixing", { lock, fix_selected_done: 1, fix_selected_total: 3, steps_checked: 1, steps_total: 3 }),
    // 仕様レビューの ☑ の数が残っていても、設計の進みとしては出さない
    look("design_writing", { lock, fix_selected_done: 8, fix_selected_total: 8 }),
    look("impl_step_writing", { lock, steps_total: 3 }, { detail: { step_lists: [list], steps } }),
    look("implementing", { lock, steps_checked: 1, steps_total: 3 }, { detail: { step_lists: [list], steps } }),
    look("impl_review_fix_step_writing", { lock }),
    look("impl_review_fixing", { lock, steps_checked: 2, steps_total: 5, fix_selected_done: 1, fix_selected_total: 3 }, { detail: { step_lists: [list], steps } }),
  ].map(lineOf);
  assert.deepEqual(lines, [
    "ai | 仕様レビュー [AI が作業中] | 観点 2/4 | チャット 7",
    "ai | 仕様レビューの指摘の修正 [AI が作業中] | 対応済み 1/3 | チャット 7",
    "ai | 設計 [AI が作業中] | チャット 7",
    "ai | 実装ステップの作成 [AI が作業中] | チャット 7",
    "ai | 実装 [AI が作業中] | いまのステップ: 欄に分ける | 実装 1/3 | チャット 7",
    "ai | 修正ステップの作成 [AI が作業中] | チャット 7",
    // いまのリストが「実装」のままなら、修正のステップとしては出さない
    "ai | 実装後レビューの指摘の修正 [AI が作業中] | レビュー修正 2/5・対応済み 1/3 | チャット 7",
  ]);
});

test("AI の番で作業していないとき: 答え待ち・送信待ち・再開待ちごとの文とボタン", () => {
  const at = "2026-12-24T03:00:00Z";
  const stall = (s: TaskStall) => lineOf(look("implementing", {}, { detail: { stall: s } }));
  assert.equal(lineOf(look("implementing", { lock: lockOf("answer_waiting") })), "human | 実装 [回答待ち] | チャット「実装」の質問に答えると、続きます。 | **チャット 7**");
  assert.equal(lineOf(look("implementing", { lock: lockOf("queued") })), "ai | 実装 [順番待ち] | 前の作業が終わると、自動で始まります。（チャット「実装」の送信待ち） | チャット 7");
  // 作業中のチャットの送信待ちを止めてあれば、前の作業が終わっても始まらない
  assert.equal(look("implementing", { lock: { ...lockOf("queued"), stuck: "paused" } })?.badge, "送信待ちが止まっています");
  assert.match(lineOf(look("implementing", { lock: { ...lockOf("queued"), stuck: "reservation" } })), /作業場所を移す予約が待っています/);
  assert.deepEqual(
    ([{ kind: "asking" }, { kind: "reconnect" }, { kind: "usage_limit", resets_at: null }, { kind: "usage_limit", resets_at: at }, { kind: "workplace" }, { kind: "resuming" }] as const).map((w) => stall(resume(w))),
    [
      "human | 実装 [回答待ち] | チャット「実装」で、続けるかを答えてください。 | 続ける・**チャット 7**",
      "ai | 実装 [自動で再開します] | 通信が戻ると、自動で続きます。 | 続ける・チャット 7",
      "ai | 実装 [使用枠を待っています] | 使用枠が戻ったら、続けるかを確かめます。 | 続ける・チャット 7",
      `ai | 実装 [使用枠を待っています] | 使用枠が戻ったら（${formatDayTime(at)}）、続けるかを確かめます。 | 続ける・チャット 7`,
      "ai | 実装 [順番待ち] | 作業場所の片付けが終わると、自動で始まります。 | チャット 7",
      "ai | 実装 [順番待ち] | まもなく始まります。 | チャット 7",
    ],
  );
  // いまの依頼も送信待ちに残っていれば、「続ける」を出さない（その依頼が外れるため）
  assert.equal(stall(resume({ kind: "reconnect" }, true)), "ai | 実装 [自動で再開します] | 通信が戻ると、自動で続きます。 | チャット 7");
  assert.equal(stall({ kind: "queue", chat: CHAT, reason: null }), "human | 実装 [送信待ちが止まっています] | チャットを開いて、送信待ちを確かめてください。 | **チャット 7**");
  assert.equal(stall({ kind: "queue", chat: CHAT, reason: "paused" }), "human | 実装 [送信待ちが止まっています] | 送信待ちを止めてあります。チャットで再開すると始まります。 | **チャット 7**");
  assert.equal(stall({ kind: "queue", chat: CHAT, reason: "note" }), "ai | 実装 [順番待ち] | ノートの準備が終わると、自動で始まります。 | チャット 7");
  // どの理由でも「続ける」は出さない
  for (const reason of QUEUE_WAIT_REASONS) {
    const buttons = look("implementing", {}, { detail: { stall: { kind: "queue", chat: CHAT, reason } } })?.buttons ?? [];
    assert.deepEqual(buttons.map(nameOf), ["チャット 7"], reason);
  }
});

test("AI の番で待ちもないとき: 全部済んでいれば次へ移すボタン（「続ける」も残す）、途中なら「続ける」", () => {
  assert.equal(
    lineOf(look("implementing", { steps_checked: 2, steps_total: 2 })),
    "human | 実装 [操作待ち] | ステップが全部済みました。実装後レビュー待ちにしますか？ | 実装 2/2 | 続ける・**実装後レビュー待ちにする**",
  );
  assert.equal(lineOf(look("implementing", { steps_checked: 1, steps_total: 2 })), "human | 実装 [AI が止まっています] | 作業の途中で止まっています。続きを頼めます。 | 実装 1/2 | **続ける**");
  // ロックと待ちが先（全部済んでいても、作業中なら作業中と出す）
  assert.equal(look("implementing", { steps_checked: 2, steps_total: 2, lock: lockOf("busy") })?.badge, "AI が作業中");
  assert.equal(look("implementing", { steps_checked: 2, steps_total: 2 }, { detail: { stall: resume({ kind: "asking" }) } })?.badge, "回答待ち");
});

test("ステップを書く状態で止まったら、続きはチャットで頼む。開くチャットもなければ前の状態へ戻すボタン", () => {
  const chats = [makeChat(9, { project_id: 1, task: makeChatTask(1, "direct") })];
  assert.equal(lineOf(look("impl_step_writing", {}, { detail: { chats } })), "human | 実装ステップの作成 [AI が止まっています] | ステップを確かめて、チャットで続きを頼みます。 | チャット 9");
  const noChat = "続きを頼むチャットがありません。前の状態に戻して、もう一度頼みます。";
  assert.equal(lineOf(look("impl_step_writing")), `human | 実装ステップの作成 [AI が止まっています] | ${noChat} | 実装待ちにする`);
  assert.equal(lineOf(look("impl_review_fix_step_writing")), `human | 修正ステップの作成 [AI が止まっています] | ${noChat} | 実装後レビュー確認にする`);
});

test("見出し: AI の番は、作業中・待ち・停止のどれでも同じ作業の名前で、状態ごとに違う", () => {
  const titles = TASK_STATES.filter(isAiTurnState).map((state) => {
    const views = [look(state, { lock: lockOf("busy") }), look(state, { lock: lockOf("answer_waiting") }), look(state, { lock: lockOf("queued") }), look(state, {}, { detail: { stall: resume({ kind: "reconnect" }) } }), look(state)];
    const [title, ...others] = new Set(views.map((v) => v?.title));
    assert.deepEqual(others, [], state);
    return title;
  });
  assert.equal(new Set(titles).size, titles.length);
});

test("どの状態・どの待ちでも、塗りつぶしは 2 つ以上にならず、あれば右端。AI の番には必ずボタンがある", () => {
  const stalls: (TaskStall | null)[] = [null, resume({ kind: "asking" }), resume({ kind: "usage_limit", resets_at: null }), ...QUEUE_WAIT_REASONS.map((reason): TaskStall => ({ kind: "queue", chat: CHAT, reason }))];
  for (const state of TASK_STATES) {
    for (const stall of stalls) {
      for (const lock of [null, lockOf("busy"), lockOf("answer_waiting"), lockOf("queued")]) {
        for (const done of [0, 2]) {
          const v = look(state, { lock, steps_checked: done, steps_total: 2, fix_selected_done: done, fix_selected_total: 2, fix_scope_open_count: done }, { detail: { stall } });
          if (v === null) continue;
          const at = v.buttons.findIndex((b) => b.primary);
          assert.ok(at === -1 || at === v.buttons.length - 1, `${state} ${lineOf(v)}`);
          assert.ok(!isAiTurnState(state) || v.buttons.length > 0, `${state} ${lineOf(v)}`);
        }
      }
    }
  }
});

test("1 行に縮めたときに残すボタン: 塗りつぶし → 「チャットを開く」 → いちばん右", () => {
  const at = (v: NextActionView | null) => compactButtonAt(v?.buttons ?? []);
  assert.equal(at(look("spec_review_fixed")), 2);
  assert.equal(at(look("implementing", {}, { detail: { stall: resume({ kind: "reconnect" }) } })), 1);
  assert.equal(at(look("spec_review_checking")), 0);
  assert.equal(at(look("done_checking")), -1);
});
