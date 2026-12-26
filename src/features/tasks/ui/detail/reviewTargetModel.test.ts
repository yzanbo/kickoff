import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { ImplWorkplaceResolution } from "@shared/tasks/workplace";
import { chatWorkplaceLabel, reviewChatCandidatesOf, reviewNewChatWorkplaceOf, reviewPlaceOf, reviewPlanOf, reviewTargetOf } from "./reviewTargetModel";

const at = (minute: number) => `2026-12-01T00:${String(minute).padStart(2, "0")}:00Z`;

const worktree = (path: string, branch: string | null = "task/0116-review", patch: Partial<GitWorktree> = {}): GitWorktree => ({
  path,
  root: path,
  branch,
  head: "abc",
  main: false,
  locked: false,
  prunable: false,
  folder_missing: false,
  ...patch,
});

test("reviewChatCandidatesOf: 直結と直結由来の子・孫を byActive 順で返し、アーカイブ・別タスク・file とその子孫を除外する", () => {
  const impl: ImplWorkplaceResolution = { kind: "worktree", worktree_path: "/wt/impl", branch: "task/0116-review", recorded: true };
  const direct = makeChat(1, { worktree_path: "/wt/impl", task: makeChatTask(116, "direct"), active_at: at(10) });
  const childSame = makeChat(2, { parent_chat_id: 1, worktree_path: "/wt/impl", task: makeChatTask(116, "inherited"), active_at: at(30) });
  const grandChildOther = makeChat(3, { parent_chat_id: 2, worktree_path: null, task: makeChatTask(116, "inherited"), active_at: at(25) });
  const archivedDirect = makeChat(4, { worktree_path: "/wt/impl", archived_at: at(40), task: makeChatTask(116, "direct"), active_at: at(40) });
  // アーカイブ済み直結親を引き継いだ生きた子チャットは候補に含める
  const childOfArchivedDirect = makeChat(5, { parent_chat_id: 4, worktree_path: "/wt/impl", task: makeChatTask(116, "inherited"), active_at: at(20) });

  // 除外対象: file チャットとその子・孫、アーカイブ済み、別タスク
  const fileChat = makeChat(6, { note_path: "_tasks/0116/spec.md", worktree_path: "/wt/impl", task: makeChatTask(116, "file"), active_at: at(50) });
  const fileChild = makeChat(7, { parent_chat_id: 6, worktree_path: "/wt/impl", task: makeChatTask(116, "inherited"), active_at: at(51) });
  const fileGrandChild = makeChat(8, { parent_chat_id: 7, worktree_path: "/wt/impl", task: makeChatTask(116, "inherited"), active_at: at(52) });
  const otherTask = makeChat(9, { worktree_path: "/wt/impl", task: makeChatTask(999, "direct"), active_at: at(60) });
  const archivedChild = makeChat(10, { parent_chat_id: 1, worktree_path: "/wt/impl", archived_at: at(61), task: makeChatTask(116, "inherited"), active_at: at(61) });

  const candidates = reviewChatCandidatesOf(
    [direct, childSame, grandChildOther, archivedDirect, childOfArchivedDirect, fileChat, fileChild, fileGrandChild, otherTask, archivedChild],
    116,
    impl,
    [worktree("/wt/impl")],
  );

  assert.deepEqual(
    candidates.map((c) => ({ id: c.chat.id, wp: c.workplaceLabel, disabled: c.disabled, reason: c.disabledReason, here: c.implHere })),
    [
      { id: 2, wp: "impl · task/0116-review", disabled: false, reason: null, here: null },
      { id: 3, wp: "本体", disabled: true, reason: "実装した作業場所と異なるため選べません", here: { kind: "main", worktree_path: null } },
      { id: 5, wp: "impl · task/0116-review", disabled: false, reason: null, here: null },
      { id: 1, wp: "impl · task/0116-review", disabled: false, reason: null, here: null },
    ],
  );
});

test("reviewChatCandidatesOf: ［実装の作業場所をここにする］は、選べない行のチャットの作業場所が本体か使えるワークツリーのときだけ出す", () => {
  const rows = (impl: ImplWorkplaceResolution, worktrees: readonly GitWorktree[] | undefined) =>
    reviewChatCandidatesOf(
      [
        makeChat(1, { worktree_path: "/wt/impl", task: makeChatTask(116, "direct"), active_at: at(40) }),
        makeChat(2, { worktree_path: "/wt/other", task: makeChatTask(116, "direct"), active_at: at(30) }),
        makeChat(3, { worktree_path: "/wt/gone", task: makeChatTask(116, "direct"), active_at: at(20) }),
        makeChat(4, { worktree_path: "/wt/prunable", task: makeChatTask(116, "direct"), active_at: at(10) }),
        makeChat(5, { worktree_path: null, task: makeChatTask(116, "direct"), active_at: at(5) }),
      ],
      116,
      impl,
      worktrees,
    ).map((c) => ({ id: c.chat.id, disabled: c.disabled, reason: c.disabledReason, here: c.implHere }));
  const list = [worktree("/wt/impl"), worktree("/wt/other", "feat/other"), worktree("/wt/prunable", "feat/p", { prunable: true })];
  const differs = "実装した作業場所と異なるため選べません";
  const missing = "このチャットのワークツリーが見つかりません";
  const main = { kind: "main", worktree_path: null };

  // 確かめられるとき: 一致する行は選べ、違う行は理由とボタン（ワークツリーが見つからない・片付けられる行は、記録しても確かめられないので出さない）
  assert.deepEqual(rows({ kind: "worktree", worktree_path: "/wt/impl", branch: "task/0116-review", recorded: true }, list), [
    { id: 1, disabled: false, reason: null, here: null },
    { id: 2, disabled: true, reason: differs, here: { kind: "worktree", worktree_path: "/wt/other" } },
    { id: 3, disabled: true, reason: missing, here: null },
    { id: 4, disabled: true, reason: missing, here: null },
    { id: 5, disabled: true, reason: differs, here: main },
  ]);
  // ワークツリーの一覧を読んでいる間は、ワークツリーの行が使えるか分からないのでボタンを出さない（本体の行は出す）
  assert.deepEqual(
    rows({ kind: "main", recorded: true }, undefined).map((r) => r.here),
    [null, null, null, null, null],
  );
  assert.deepEqual(
    rows({ kind: "worktree", worktree_path: "/wt/impl", branch: null, recorded: true }, undefined).map((r) => r.here),
    [null, null, null, null, main],
  );
  // 確かめられないとき: どの行も選べず、理由は上の知らせに出すので行には書かない。使える作業場所の行にはボタンを出す
  assert.deepEqual(rows({ kind: "unavailable", reason: "missing_worktree", worktree_path: "/wt/impl", recorded: true }, list.slice(1)), [
    { id: 1, disabled: true, reason: missing, here: null },
    { id: 2, disabled: true, reason: null, here: { kind: "worktree", worktree_path: "/wt/other" } },
    { id: 3, disabled: true, reason: missing, here: null },
    { id: 4, disabled: true, reason: missing, here: null },
    { id: 5, disabled: true, reason: null, here: main },
  ]);
});

test("reviewTargetOf: 実装場所が一致する候補の先頭（byActive 最上位）を選び、なければ新しいチャットにする", () => {
  const impl: ImplWorkplaceResolution = { kind: "worktree", worktree_path: "/wt/impl", branch: "task/0116-review", recorded: true };
  const parentDirect = makeChat(10, { worktree_path: "/wt/impl", archived_at: at(5), task: makeChatTask(116, "direct"), active_at: at(5) });
  const mismatch = makeChat(1, { parent_chat_id: 10, worktree_path: null, task: makeChatTask(116, "inherited"), active_at: at(50) });
  const match = makeChat(2, { parent_chat_id: 10, worktree_path: "/wt/impl", task: makeChatTask(116, "inherited"), active_at: at(20) });
  // 親を辿れない孤立した inherited は安全側で候補に含めない
  const orphan = makeChat(3, { parent_chat_id: 999, worktree_path: "/wt/impl", task: makeChatTask(116, "inherited"), active_at: at(60) });

  const candidates = reviewChatCandidatesOf([parentDirect, mismatch, match, orphan], 116, impl, [worktree("/wt/impl")]);
  assert.deepEqual(candidates.map((c) => c.chat.id), [1, 2]);
  // 不一致チャットが最新でも、選べる候補の中から選ぶ
  assert.equal(reviewTargetOf(null, candidates), 2);
  // 選べないチャットを指定しても選べる先頭へ戻る
  assert.equal(reviewTargetOf(1, candidates), 2);
  assert.equal(reviewTargetOf("new", candidates), "new");

  // 選べるチャットが 1 件もなければ "new"
  const onlyMismatch = reviewChatCandidatesOf([parentDirect, mismatch], 116, impl, [worktree("/wt/impl")]);
  assert.equal(reviewTargetOf(null, onlyMismatch), "new");
});

test("reviewNewChatWorkplaceOf & chatWorkplaceLabel: 確かめられれば実装した作業場所、確かめられなければ理由と選べる作業場所を返す", () => {
  assert.equal(chatWorkplaceLabel({ worktree_path: null, branch: null }, undefined), "本体");
  assert.equal(chatWorkplaceLabel({ worktree_path: "/wt/impl", branch: "feat/x" }, undefined), "impl · feat/x");

  assert.deepEqual(reviewNewChatWorkplaceOf({ kind: "main", recorded: true }, undefined), { kind: "impl", worktreePath: null, label: "本体" });
  assert.deepEqual(reviewNewChatWorkplaceOf({ kind: "worktree", worktree_path: "/wt/impl", branch: "task/0116", recorded: true }, [worktree("/wt/impl", "task/0116-b")]), {
    kind: "impl",
    worktreePath: "/wt/impl",
    label: "impl · task/0116-b",
  });

  // 確かめられないとき: 使えるワークツリー（本体・片付けられる・フォルダがないものを除く）→ 本体の順。選べるワークツリーがあれば初めは選ばない
  const finished = { kind: "unavailable", reason: "finished", worktree_path: null, recorded: false } as const;
  const list = [
    worktree("/repo", "main", { main: true }),
    worktree("/wt/a", "feat/a"),
    worktree("/wt/gone", "feat/gone", { prunable: true }),
    worktree("/wt/b/app", "feat/b", { root: "/wt/b", folder_missing: true }),
  ];
  const picked = reviewNewChatWorkplaceOf(finished, list);
  assert.equal(picked.kind, "pick");
  if (picked.kind !== "pick") return;
  assert.match(picked.reason, /片付け済み/);
  assert.deepEqual(picked.options, [
    { value: "/wt/a", label: "a · feat/a", workplace: { kind: "worktree", worktree_path: "/wt/a" } },
    { value: "main", label: null, workplace: { kind: "main", worktree_path: null } },
  ]);
  assert.equal(picked.initial, null);
  // 使えるワークツリーがないと分かれば本体を初めから選ぶ。一覧を読んでいる間は選ばない
  assert.equal((reviewNewChatWorkplaceOf(finished, list.slice(2)) as { initial: string | null }).initial, "main");
  assert.deepEqual(reviewNewChatWorkplaceOf(finished, undefined), {
    kind: "pick",
    reason: "実装したワークツリーが片付け済みのため作業場所を確認できません",
    options: [{ value: "main", label: null, workplace: { kind: "main", worktree_path: null } }],
    initial: null,
  });
});

test("reviewPlaceOf & reviewPlanOf: 確かめられないときは選んだ作業場所で新しいチャットを始め、頼む前にそれを記録する", () => {
  const impl = reviewNewChatWorkplaceOf({ kind: "worktree", worktree_path: "/wt/impl", branch: "feat/x", recorded: true }, [worktree("/wt/impl", "feat/x")]);
  // 確かめられるとき: 新しいチャットは実装した作業場所で始め、記録は書き換えない
  assert.equal(reviewPlaceOf(impl, "main"), null);
  assert.deepEqual(reviewPlanOf("new", " 見てください ", impl, null), {
    plan: { kind: "new_chat", text: "見てください", newWorktree: null, worktreePath: "/wt/impl" },
    record: null,
  });
  assert.deepEqual(reviewPlanOf(7, "見てください", impl, null), { plan: { kind: "existing", chatId: 7, text: "見てください", newWorktree: null, worktreePath: null }, record: null });
  assert.equal(reviewPlanOf("new", "  ", impl, null), null);

  const pick = reviewNewChatWorkplaceOf({ kind: "unavailable", reason: "unknown", worktree_path: null, recorded: false }, [worktree("/wt/a", "feat/a")]);
  // 作業場所を選ぶまでは始められない。もう選べない作業場所を選んでいたら、初めの選び（ここではなし）へ戻す
  assert.equal(reviewPlaceOf(pick, null), null);
  assert.equal(reviewPlanOf("new", "見てください", pick, null), null);
  assert.equal(reviewPlanOf("new", "見てください", pick, "/wt/gone"), null);
  assert.deepEqual(reviewPlanOf("new", "見てください", pick, "/wt/a"), {
    plan: { kind: "new_chat", text: "見てください", newWorktree: null, worktreePath: "/wt/a" },
    record: { kind: "worktree", worktree_path: "/wt/a" },
  });
  assert.deepEqual(reviewPlanOf("new", "見てください", pick, "main"), {
    plan: { kind: "new_chat", text: "見てください", newWorktree: null, worktreePath: null },
    record: { kind: "main", worktree_path: null },
  });
  // 初めから本体を選んでいるとき（使えるワークツリーがない）は、そのまま始められる
  const onlyMain = reviewNewChatWorkplaceOf({ kind: "unavailable", reason: "unknown", worktree_path: null, recorded: false }, []);
  assert.equal(reviewPlaceOf(onlyMain, null)?.value, "main");
  assert.deepEqual(reviewPlanOf("new", "見てください", onlyMain, null)?.record, { kind: "main", worktree_path: null });
});

test("reviewChatCandidatesOf: 作業場所を移す予約があるチャットは、移す先で選べるかを決める。まだ移っていないので、実装の作業場所の記録は書き換えさせない", () => {
  const impl: ImplWorkplaceResolution = { kind: "worktree", worktree_path: "/wt/impl", branch: "task/0116-review", recorded: true };
  const chats = [makeChat(1, { worktree_path: null, task: makeChatTask(116), active_at: at(2) }), makeChat(2, { worktree_path: "/wt/impl", task: makeChatTask(116), active_at: at(1) })];
  const moves = [
    { chat_id: 1, label: "ワークツリー（task/0116-review）", worktree_path: "/wt/impl" },
    { chat_id: 2, label: "新しいワークツリー（feat/x）", worktree_path: "/wt/feat-x" },
  ];
  assert.deepEqual(
    reviewChatCandidatesOf(chats, 116, impl, [worktree("/wt/impl")], moves).map((c) => [c.workplaceLabel, c.disabledReason, c.implHere]),
    [
      ["予約の移動先: ワークツリー（task/0116-review）", null, null],
      ["予約の移動先: 新しいワークツリー（feat/x）", "実装した作業場所と異なるため選べません", null],
    ],
  );
});
