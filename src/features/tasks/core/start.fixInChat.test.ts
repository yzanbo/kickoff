import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { TaskDetail } from "@shared/tasks/types";
import type { Log } from "@/foundation/core/kernel";
import { Conflict } from "@/foundation/core/errors";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { testStore } from "@/app/core/testing/testStore";
import { createTaskEdits } from "./edits";
import { createTaskService, type TaskNotes } from "./service";
import { createTaskStart } from "./start";
import { createTaskWorkplaceResolver } from "./workplace";

test("fixInChat: sendChat が失敗したら実装後レビュー確認・選択なし・不発イベント除去・控え整合へロールバックする", async () => {
  const store = testStore();
  try {
    const clock = manualClock(Date.parse("2026-12-01T00:00:00.000Z"));
    const rootDir = tempDir();
    const project = store.projects.create({ name: "p", repo_path: tempDir(), provider: "claude" });
    const busEvents: BusEvent[] = [];
    const notes: TaskNotes = {
      dirOf: (p) => path.join(rootDir, p.name),
      create: async () => undefined,
      move: async () => undefined,
      trash: async () => "",
      watch: () => undefined,
    };
    const noopLog: Log = { info: () => undefined, warn: () => undefined, error: () => undefined };
    const workplace = createTaskWorkplaceResolver({
      directChatIdsOf: (taskId) => service.links.directChatIdsOf(taskId),
      chatOf: (id) => store.chats.get(id),
      workplaceMoves: (id) => store.events.workplaceMoves(id),
    });
    const service = createTaskService({
      db: store.db,
      clock,
      log: noopLog,
      publish: (e) => busEvents.push(e),
      notes,
      chatsOf: () => [],
      chatsChanged: () => undefined,
      importChats: () => new Map(),
      implWorkplaceOf: (p, t) => workplace.resolve(p, t),
    });
    const task = service.tasks.insert({
      project_id: project.id,
      number: 1,
      folder: "0001_修正開始失敗",
      state: "impl_review_checking",
      impl_workplace_kind: "main",
      impl_worktree_path: null,
    });
    const taskDir = service.folderPathOf(project, task.folder);
    fs.mkdirSync(taskDir, { recursive: true });
    const r1 = service.reviews.createReview(task.id, "impl", { workplace: { kind: "main", worktree_path: null }, snapshot: null, at: clock.iso() });
    // ☑ のない指摘を、直しを始めるときに選ぶ（取り消すと、そのとき付けた ☑ だけが外れる）
    const chip = { needsHuman: false, question: null, options: null, skipReason: null };
    const f1 = service.reviews.addFinding(task.id, { reviewId: r1.id, side: "impl", part: "code", title: "修正対象A", body: "本文", evidence: null, chip, selected: false, actor: "ai" });
    service.reviews.completeReview(r1.id, clock.iso());
    await service.backupTask(project, task.id);

    const edits = createTaskEdits(service, clock, { chatTitle: () => null, projectName: () => null });
    const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "作業チャット", status: "completed", worktree_path: "/tmp/wt-1" });
    const beforeEvents = service.records.events.list(task.id).map((e) => e.id);
    const start = createTaskStart({
      db: store.db,
      log: noopLog,
      publish: (e) => busEvents.push(e),
      service,
      branchSettings: service.branchSettings,
      chats: { link: () => undefined },
      edits,
      startChat: async () => chat,
      chatOf: (id) => store.chats.get(id),
      implWorkplace: async () => ({ kind: "main", recorded: true }),
      sendChat: async () => {
        // sendChat が呼ばれる瞬間は DB が review_fixing・☑・新しい実装作業場所になっている
        const row = service.require(project, 1);
        assert.equal(row.state, "impl_review_fixing");
        assert.equal(row.impl_workplace_kind, "worktree");
        assert.equal(row.impl_worktree_path, "/tmp/wt-1");
        const mid = await service.detail(project, 1);
        assert.equal(mid.findings[0]?.selected_for_fix, true);
        throw new Conflict("送信に失敗しました");
      },
      providers: {} as never,
      visible: () => true,
      verifyReview: async () => ({ ok: true }),
    });

    await assert.rejects(
      start.fixInChat(project, 1, { chat_id: chat.id, text: "直して", fix_finding_ids: [f1.id] }),
      /送信に失敗しました/,
    );

    const after: TaskDetail = await service.detail(project, 1);
    assert.equal(after.task.state, "impl_review_checking");
    assert.equal(after.task.state_changed_at, task.state_changed_at);
    assert.deepEqual(after.impl_workplace, { kind: "main", recorded: true });
    assert.equal(after.findings[0]?.selected_for_fix, false);
    assert.deepEqual(after.events.map((e) => e.id), beforeEvents);

    const backup = JSON.parse(fs.readFileSync(path.join(taskDir, ".kickoff-task.json"), "utf8"));
    assert.equal(backup.state, "impl_review_checking");
    assert.equal(backup.impl_workplace_kind, "main");
    assert.equal(backup.impl_worktree_path, null);
    assert.deepEqual(backup.history, []);
  } finally {
    store.close();
  }
});
