// API のテスト: 取り込み待ちの取り込み（印から・控えから・同じ番号のフォルダ・名前が番号で始まるチャット・まとめて取り込む）。共通の準備は testing/testServer.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { Chat } from "@shared/chat/types";
import type { TaskEventDetail } from "@shared/tasks/history";
import type { TaskDetail } from "@shared/tasks/types";
import { setup } from "@/app/core/testing/testServer";

function setupImports() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "_tasks");
  const board = async () => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const importFolders = async (...folders: string[]) => (await t.api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders } })).body;
  /** タスクの置き場にフォルダと中のファイルを作る（Kickoff の外で置いたもの） */
  const folder = (name: string, files: Record<string, string> = {}) => {
    fs.mkdirSync(path.join(root, name), { recursive: true });
    for (const [file, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, name, file)), { recursive: true });
      fs.writeFileSync(path.join(root, name, file), content);
    }
  };
  const chat = (title: string): Chat => t.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed" });
  const kinds = async (number: number) => (await detail(number)).events.map((e) => e.detail.kind);
  return { ...t, projectId, root, board, detail, importFolders, folder, chat, kinds };
}

test("印から取り込む: 印を状態にし、フォルダと同じ名前の仕様書から印を外す（ほかのファイルは変えない）。一覧を読むだけでは取り込まない", async () => {
  const { root, board, detail, importFolders, folder, kinds } = setupImports();
  folder("0083_【仕様済】移したもの", { "_spec/【仕様済】移したもの.md": "仕様", "メモ.md": "メモ" });
  folder("0043_【取消】古い案");
  await board();
  assert.deepEqual((await board()).tasks, []);

  const result = await importFolders("0083_【仕様済】移したもの", "0043_【取消】古い案");
  assert.deepEqual(result, { imported: [83, 43], failed: [], kept_backups: [], dropped_waits: [] });
  assert.deepEqual(fs.readdirSync(path.join(root, "0083_移したもの")).filter((f) => !f.startsWith(".")).sort(), ["_spec", "メモ.md"]);
  assert.deepEqual(fs.readdirSync(path.join(root, "0083_移したもの", "_spec")), ["移したもの.md"]);
  assert.equal(fs.existsSync(path.join(root, "0083_【仕様済】移したもの")), false);
  // 印からはステップのリストを作らない（ステップを書くと「実装 1」ができ、実装中に入ったときに確定する）
  const waiting = await detail(83);
  assert.deepEqual([waiting.task.name, waiting.task.folder, waiting.task.state, waiting.step_lists], ["移したもの", "0083_移したもの", "impl_waiting", []]);
  // 理由の書かれていない取消のまま取り込む（1 件の画面が「理由が書かれていません」と出す）
  const cancelled = (await detail(43)).task;
  assert.deepEqual([cancelled.name, cancelled.state, cancelled.cancel_reason], ["古い案", "cancelled", null]);
  assert.deepEqual(await kinds(83), ["imported"]);
  assert.deepEqual((await detail(83)).events[0]?.detail, { kind: "imported", from_backup: false });
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, "0083_移したもの", ".kickoff-task.json"), "utf8")).state, "impl_waiting");
  assert.deepEqual((await board()).pending, []);
});

test("控えから戻す: 状態・理由・ステップとチェック・参考資料・状態の記録を控えのとおりに戻す（印より控え。印は名前から外す。リストのない控えは「実装 1」にする）", async () => {
  const { importFolders, folder, detail, board } = setupImports();
  const backup = {
    kind: "kickoff-task",
    version: 1,
    number: 6,
    name: "控えあり",
    state: "implementing",
    state_changed_at: "2026-11-02T00:00:00.000Z",
    cancel_reason: "前に書いた理由",
    steps_confirmed_at: "2026-11-01T00:00:00.000Z",
    steps: [
      { text: "一つ目", checked_at: "2026-11-03T00:00:00.000Z", checked_by: "ai" },
      { text: "二つ目", checked_at: null, checked_by: null },
    ],
    refs: [{ kind: "url", target: "https://example.com", memo: "なぜ" }],
    history: [{ from: "impl_waiting", to: "implementing", reason: null, actor: "ai", at: "2026-11-02T00:00:00.000Z" }],
  };
  folder("0006_【済】控えあり", { ".kickoff-task.json": JSON.stringify(backup) });
  assert.deepEqual((await board()).pending.map((p) => [p.number, p.mark, p.backup]), [[6, "done", { state: "implementing", steps_total: 2, steps_checked: 1 }]]);

  assert.deepEqual(await importFolders("0006_【済】控えあり"), { imported: [6], failed: [], kept_backups: [], dropped_waits: [] });
  const d = await detail(6);
  assert.deepEqual([d.task.folder, d.task.state, d.task.state_changed_at, d.task.cancel_reason], ["0006_控えあり", "implementing", "2026-11-02T00:00:00.000Z", "前に書いた理由"]);
  // リストを持つ前の控えは、確定の時刻をいまのリストの確定にし、いちばん下の行を完了条件にする
  assert.deepEqual(
    d.step_lists.map((l) => [l.kind, l.number, l.confirmed_at]),
    [["impl", 1, "2026-11-01T00:00:00.000Z"]],
  );
  assert.deepEqual(
    d.steps.map((s) => [s.text, s.checked_at, s.checked_by, s.list_id === d.step_lists.at(0)?.id, s.is_goal]),
    [
      ["一つ目", "2026-11-03T00:00:00.000Z", "ai", true, false],
      ["二つ目", null, null, true, true],
    ],
  );
  assert.deepEqual(d.refs.map((r) => [r.kind, r.target, r.memo]), [["url", "https://example.com", "なぜ"]]);
  const records: [TaskEventDetail, string, string][] = d.events.map((e) => [e.detail, e.actor, e.created_at]);
  assert.deepEqual(records[0], [{ kind: "state", from: "impl_waiting", to: "implementing", reason: null }, "ai", "2026-11-02T00:00:00.000Z"]);
  assert.deepEqual(records[1]?.slice(0, 2), [{ kind: "imported", from_backup: true }, "user"]);
});

test("古い控えから戻す: 古い状態の id はいまの状態へ割り当てて読み、再レビューの印の付いたレビュー待ちは実装後レビュー修正済みにする。書き出す控えはいまの id", async () => {
  const { root, importFolders, folder, detail, board } = setupImports();
  const backup = {
    kind: "kickoff-task",
    version: 1,
    number: 7,
    name: "古い控え",
    state: "review_waiting",
    state_changed_at: "2026-11-03T00:00:00.000Z",
    cancel_reason: null,
    steps_confirmed_at: "2026-11-01T00:00:00.000Z",
    needs_re_review: true,
    steps: [{ text: "作る", checked_at: "2026-11-02T00:00:00.000Z", checked_by: "ai" }],
    refs: [],
    history: [
      { from: "ready", to: "running", reason: null, actor: "ai", at: "2026-11-02T00:00:00.000Z" },
      { from: "review_fixing", to: "review_waiting", reason: null, actor: "ai", at: "2026-11-03T00:00:00.000Z" },
    ],
  };
  folder("0007_古い控え", { ".kickoff-task.json": JSON.stringify(backup) });
  assert.deepEqual((await board()).pending.map((p) => p.backup?.state), ["impl_review_fixed"]);

  assert.deepEqual(await importFolders("0007_古い控え"), { imported: [7], failed: [], kept_backups: [], dropped_waits: [] });
  const d = await detail(7);
  assert.equal(d.task.state, "impl_review_fixed");
  assert.deepEqual(
    d.events.flatMap((e) => (e.detail.kind === "state" ? [[e.detail.from, e.detail.to]] : [])),
    [
      ["impl_waiting", "implementing"],
      ["impl_review_fixing", "impl_review_fixed"],
    ],
  );
  const saved = JSON.parse(fs.readFileSync(path.join(root, "0007_古い控え", ".kickoff-task.json"), "utf8"));
  assert.deepEqual([saved.state, "needs_re_review" in saved, saved.history.map((h: { to: string }) => h.to)], ["impl_review_fixed", false, ["implementing", "impl_review_fixed"]]);
});

test("消したタスク: フォルダはゴミ箱から戻せ、戻すと取り込み待ちに出て控えから戻せる。つないだチャットは消さず、戻しても戻らない", async () => {
  const { api, k, projectId, root, board, detail, importFolders, chat, store } = setupImports();
  await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "消す" } });
  const params = { projectId, number: 1 };
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "調べる" } });
  const linked = chat("相談");
  await api("POST /api/projects/:projectId/tasks/:number/chats", { params, body: { chat_id: linked.id } });
  // 控えをまだ書いていない記録も、消す前に書き終えるので一緒に戻る
  const branches = () => k.db.prepare("SELECT name, tip, remote, remote_branch, remote_repo, recorded_at FROM task_branches").all();
  k.db.exec("INSERT INTO task_branches (task_id, name, tip, remote, remote_branch, remote_repo, recorded_at) SELECT id, 'feat', 'abc', 'origin', 'feat', 'github.com/me/app', '2026-12-01T00:00:00.000Z' FROM tasks");
  const recorded = branches();
  assert.equal((await api("DELETE /api/projects/:projectId/tasks/:number", { params })).status, 204);
  assert.deepEqual(branches(), []);
  assert.equal(fs.existsSync(path.join(root, "0001_消す")), false);
  assert.equal(store.chats.get(linked.id)?.title, "相談");
  assert.equal(store.chats.get(linked.id)?.task, null);

  const trashed = (await api("GET /api/projects/:projectId/trash", { params: { projectId } })).body;
  const item = trashed.find((i) => i.label === "0001_消す");
  assert.ok(item, "フォルダがゴミ箱にある");
  assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: {} })).status, 200);
  // 控えの進みは一覧の行と同じ決まり（仕様作成は出さないので 0）
  assert.deepEqual((await board()).pending.map((p) => [p.folder, p.backup]), [["0001_消す", { state: "spec_writing", steps_total: 0, steps_checked: 0 }]]);

  assert.deepEqual(await importFolders("0001_消す"), { imported: [1], failed: [], kept_backups: [], dropped_waits: [] });
  assert.deepEqual([recorded.length, branches()], [1, recorded]);
  const back = await detail(1);
  assert.deepEqual([back.task.folder, back.task.state, back.steps.map((s) => s.text), back.chats.length], ["0001_消す", "spec_writing", ["調べる"], 0]);
  assert.equal((await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "次" } })).body.task.number, 2);
});

test("同じ番号のフォルダは取り込めない（DB に記録したフォルダが正）。ないフォルダも理由を返し、ほかは取り込む", async () => {
  const { api, projectId, board, importFolders, folder } = setupImports();
  await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "設計" } });
  folder("0001_写し");
  folder("0002_新しい");
  const pending = (await board()).pending;
  assert.deepEqual(pending.map((p) => [p.folder, p.duplicate]), [["0001_写し", true], ["0002_新しい", false]]);

  const result = await importFolders("0001_写し", "ない", "0002_新しい");
  assert.deepEqual(result.imported, [2]);
  assert.deepEqual(result.failed.map((f) => f.folder), ["0001_写し", "ない"]);
  assert.match(result.failed[0]?.error ?? "", /同じ番号（0001）のタスクがある/);
  assert.deepEqual((await board()).pending.map((p) => p.folder), ["0001_写し"]);
});

test("名前が番号で始まるチャット（2 つの形・アーカイブしたものも）をつなぎ、名前から番号と印を外す。ほかのタスクにつながるもの・子チャットは触らない", async () => {
  const { api, store, projectId, board, detail, importFolders, folder, chat } = setupImports();
  const other = (await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "ほか" } })).body.task.number as number;
  folder("0083_【仕様済】移したもの");
  const spec = chat("0083_【仕様済】移したもの");
  const archived = chat("0083 【仕様済】続き");
  store.chats.archive(archived.id, true);
  const taken = chat("0083_ほかにつないだ");
  await api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: other }, body: { chat_id: taken.id } });
  const unrelated = chat("0084_番号の違う");
  // 子チャットは親と同じタスクになるので、名前が番号で始まっていてもつながない
  const child = store.chats.create({ project_id: projectId, provider: "claude", title: "0083_子", status: "completed", parent_chat_id: unrelated.id });

  const listed = (await board()).pending[0]?.chats;
  assert.deepEqual(listed, [
    { id: spec.id, title: "0083_【仕様済】移したもの", archived: false },
    { id: archived.id, title: "0083 【仕様済】続き", archived: true },
  ]);

  await importFolders("0083_【仕様済】移したもの");
  const d = await detail(83);
  assert.deepEqual(d.chats.map((c) => [c.id, c.title, c.task?.link]).sort(), [
    [spec.id, "移したもの", "direct"],
    [archived.id, "続き", "direct"],
  ].sort());
  assert.deepEqual(
    d.events.flatMap((e) => (e.detail.kind === "chat_linked" ? [e.detail.title] : [])),
    ["移したもの", "続き"],
  );
  assert.deepEqual([taken, unrelated, child].map((c) => store.chats.get(c.id)?.title), ["0083_ほかにつないだ", "0084_番号の違う", "0083_子"]);
  assert.equal((await detail(other)).chats.some((c) => c.id === taken.id), true);
});

test("旧控えと新控えの取り込み: 完了回数が重複せず、レビュー履歴・再指摘・☑・状態を往復復元できる", async () => {
  const { root, detail, importFolders, folder } = setupImports();

  // 1. 旧控え（reviews なし）: history の reviewing → confirming から 2 回を復元し、新控えを書き出す
  const legacyBackup = {
    kind: "kickoff-task",
    version: 1,
    number: 70,
    name: "旧控え",
    state: "confirming",
    state_changed_at: "2026-11-05T00:00:00.000Z",
    cancel_reason: null,
    steps_confirmed_at: "2026-11-01T00:00:00.000Z",
    round: 2,
    steps: [
      { text: "実装する", round: 1, kind: "run", checked_at: "2026-11-02T00:00:00.000Z", checked_by: "ai" },
      // 回ごとのレビューの観点は、その回の最後の実装後レビューの観点として読む（部分はコード）
      { text: "型を見る", round: 2, kind: "review", checked_at: "2026-11-04T00:00:00.000Z", checked_by: "ai" },
    ],
    refs: [],
    history: [
      { from: "reviewing", to: "confirming", reason: null, actor: "ai", at: "2026-11-02T01:00:00.000Z" },
      { from: "confirming", to: "considering", reason: null, actor: "user", at: "2026-11-03T00:00:00.000Z" },
      { from: "reviewing", to: "confirming", reason: null, actor: "ai", at: "2026-11-05T00:00:00.000Z" },
    ],
  };
  folder("0070_旧控え", { ".kickoff-task.json": JSON.stringify(legacyBackup) });
  assert.deepEqual(await importFolders("0070_旧控え"), { imported: [70], failed: [], kept_backups: [], dropped_waits: [] });
  const d70 = await detail(70);
  assert.equal(d70.task.state, "impl_review_checking");
  assert.equal(d70.task.review_completed_count, 2);
  assert.deepEqual(
    d70.reviews.map((r) => [r.side, r.review_number, r.status, r.finding_count, r.completed_at]),
    [
      ["impl", 1, "completed", null, "2026-11-02T01:00:00.000Z"],
      ["impl", 2, "completed", null, "2026-11-05T00:00:00.000Z"],
    ],
  );
  assert.equal(d70.steps.length, 1);
  assert.deepEqual(
    d70.viewpoints.map((v) => [v.review_id, v.part, v.text, v.checked_by]),
    [[d70.reviews[1]?.id, "code", "型を見る", "ai"]],
  );

  // 書き出された新控えを別番号フォルダへ写して再取り込みしても、history と二重カウントされない
  const rewritten = JSON.parse(fs.readFileSync(path.join(root, "0070_旧控え", ".kickoff-task.json"), "utf8"));
  // 新しい控えは回を持たず、記録に側と観点を持つ
  assert.deepEqual(
    [rewritten.round, rewritten.steps.map((st: object) => "kind" in st), rewritten.reviews.map((r: { side: string; viewpoints: unknown[] }) => [r.side, r.viewpoints.length])],
    [undefined, [false], [["impl", 0], ["impl", 1]]],
  );
  folder("0071_再取り込み", { ".kickoff-task.json": JSON.stringify({ ...rewritten, number: 71, name: "再取り込み" }) });
  assert.deepEqual(await importFolders("0071_再取り込み"), { imported: [71], failed: [], kept_backups: [], dropped_waits: [] });
  const d71 = await detail(71);
  assert.equal(d71.task.review_completed_count, 2);
  assert.equal(d71.reviews.length, 2);
  assert.deepEqual(d71.viewpoints.map((v) => v.text), ["型を見る"]);

  // 2. 新控え（レビュー 2 回・再指摘・☑・実装後レビュー修正済み）を往復復元しても重複しない
  const richBackup = {
    kind: "kickoff-task",
    version: 1,
    number: 72,
    name: "新控え",
    state: "impl_review_fixed",
    state_changed_at: "2026-11-10T03:00:00.000Z",
    cancel_reason: null,
    steps_confirmed_at: "2026-11-10T00:00:00.000Z",
    round: 1,
    steps: [{ text: "実装", round: 1, kind: "run", checked_at: "2026-11-10T00:30:00.000Z", checked_by: "ai" }],
    reviews: [
      {
        review_number: 1,
        impl_round: 1,
        status: "completed",
        workplace_kind: "worktree",
        worktree_path: "/tmp/wt-72",
        finding_count: 1,
        started_at: "2026-11-10T01:00:00.000Z",
        completed_at: "2026-11-10T01:30:00.000Z",
      },
      {
        review_number: 2,
        impl_round: 1,
        status: "completed",
        workplace_kind: "worktree",
        worktree_path: "/tmp/wt-72",
        finding_count: 1,
        started_at: "2026-11-10T02:00:00.000Z",
        completed_at: "2026-11-10T02:30:00.000Z",
      },
    ],
    findings: [
      {
        first_review_number: 1,
        title: "null チェック漏れ",
        body: "未入力時に例外",
        evidence: "src/foo.ts:42",
        status: "fixed",
        resolution: "ガードを足した",
        selected_for_fix: true,
        created_by: "ai",
        updated_by: "ai",
        created_at: "2026-11-10T01:10:00.000Z",
        updated_at: "2026-11-10T02:50:00.000Z",
        entries: [
          { review_number: 1, kind: "reported", note: null, actor: "ai", created_at: "2026-11-10T01:10:00.000Z" },
          { review_number: null, kind: "fixed", note: "1 回目の修正", actor: "ai", created_at: "2026-11-10T01:40:00.000Z" },
          { review_number: 2, kind: "reopened", note: "空文字も漏れていた", actor: "ai", created_at: "2026-11-10T02:10:00.000Z" },
          { review_number: null, kind: "fixed", note: "ガードを足した", actor: "ai", created_at: "2026-11-10T02:50:00.000Z" },
        ],
      },
    ],
    refs: [],
    history: [
      { from: "impl_reviewing", to: "impl_review_checking", reason: null, actor: "ai", at: "2026-11-10T01:30:00.000Z" },
      { from: "impl_reviewing", to: "impl_review_checking", reason: null, actor: "ai", at: "2026-11-10T02:30:00.000Z" },
    ],
  };
  folder("0072_新控え", { ".kickoff-task.json": JSON.stringify(richBackup) });
  assert.deepEqual(await importFolders("0072_新控え"), { imported: [72], failed: [], kept_backups: [], dropped_waits: [] });
  const d72 = await detail(72);
  assert.equal(d72.task.state, "impl_review_fixed");
  assert.equal(d72.task.review_completed_count, 2);
  // ☑ は未対応の指摘にだけ戻す。側・部分・チップを持つ前の控えは、移行と同じく実装側・コード・AI に任せてよい（修正の状態でないので修正の記録は作らない）
  assert.deepEqual([d72.task.fix_selected_total, d72.task.fix_selected_done], [0, 0]);
  assert.deepEqual(
    d72.findings.map((f) => [f.side, f.part, f.selected_for_fix, f.needs_human, f.answer]),
    [["impl", "code", false, false, null]],
  );
  assert.equal(d72.reviews.length, 2);
  assert.equal(d72.findings.length, 1);
  assert.deepEqual(
    d72.findings[0]?.entries.map((e) => [e.kind, e.review_number, e.note]),
    [
      ["reported", 1, null],
      ["fixed", null, "1 回目の修正"],
      ["reopened", 2, "空文字も漏れていた"],
      ["fixed", null, "ガードを足した"],
    ],
  );

  // 作業場所の組み合わせが不整合（worktree なのに worktree_path: null）な回は、その回の作業場所だけを未記録として読み、控えのほかは戻す
  const invalidWpBackup = {
    ...richBackup,
    number: 73,
    name: "不正作業場所控え",
    reviews: [{ ...richBackup.reviews[0], workplace_kind: "worktree", worktree_path: null }],
  };
  folder("0073_不正作業場所控え", { ".kickoff-task.json": JSON.stringify(invalidWpBackup) });
  assert.deepEqual(await importFolders("0073_不正作業場所控え"), { imported: [73], failed: [], kept_backups: [], dropped_waits: [] });
  const d73 = await detail(73);
  assert.equal(d73.task.state, "impl_review_fixed");
  assert.deepEqual(
    d73.reviews.map((r) => [r.review_number, r.status, r.workplace_kind, r.worktree_path]),
    [[1, "completed", null, null]],
  );
  assert.equal(d73.findings.length, 1);

  // 3. 実装作業場所（impl_workplace_kind / impl_worktree_path）の保存と復元。不整合の組み合わせは実装作業場所だけを未記録として読む
  const implBackup = {
    ...richBackup,
    number: 74,
    name: "実装作業場所復元",
    state: "implementing",
    impl_workplace_kind: "worktree",
    impl_worktree_path: "/repo-wt-74",
  };
  folder("0074_実装作業場所復元", { ".kickoff-task.json": JSON.stringify(implBackup) });
  assert.deepEqual(await importFolders("0074_実装作業場所復元"), { imported: [74], failed: [], kept_backups: [], dropped_waits: [] });
  const d74 = await detail(74);
  assert.deepEqual(d74.impl_workplace, { kind: "unavailable", reason: "missing_worktree", worktree_path: "/repo-wt-74", recorded: true });
  const saved74 = JSON.parse(fs.readFileSync(path.join(root, "0074_実装作業場所復元", ".kickoff-task.json"), "utf8"));
  assert.deepEqual([saved74.impl_workplace_kind, saved74.impl_worktree_path], ["worktree", "/repo-wt-74"]);

  const invalidImplBackup = { ...implBackup, number: 75, name: "不正実装作業場所", impl_worktree_path: null };
  folder("0075_不正実装作業場所", { ".kickoff-task.json": JSON.stringify(invalidImplBackup) });
  assert.deepEqual(await importFolders("0075_不正実装作業場所"), { imported: [75], failed: [], kept_backups: [], dropped_waits: [] });
  const d75 = await detail(75);
  assert.equal(d75.task.state, "implementing");
  assert.equal(d75.steps.length, 1);
  assert.deepEqual(d75.impl_workplace, { kind: "unavailable", reason: "unknown", worktree_path: null, recorded: false });
  const saved75 = JSON.parse(fs.readFileSync(path.join(root, "0075_不正実装作業場所", ".kickoff-task.json"), "utf8"));
  assert.deepEqual([saved75.impl_workplace_kind, saved75.impl_worktree_path], [null, null]);
});
