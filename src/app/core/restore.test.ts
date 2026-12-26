// DB を控えに戻したあとの直し（afterRestore.ts と、機能の afterRestore）: 控えのあとに進んだファイルを失わず、控えの時点の「途中の仕事」を続けない
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test, vi } from "vitest";
import { newReservation } from "@shared/chat/reservation";
import { MEETING_RECORDING_DATA_FOLDER } from "@shared/meetingRecording/types";
import { TASK_BACKUP_FILE } from "@shared/tasks/names";
import type { RestoreContext } from "@/foundation/core/feature";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import type { AgentProvider } from "@/features/ai/core";
import { fakeClaudeSdk } from "@/features/ai/core/testing";
import { CliProvider } from "@/features/chat/core/sessions/testing/cleanupCore";
import { createRecordingStore } from "@/features/meetingRecording/core/store";
import { repairRestoredDb, repairRestoredFiles, RESTORE_FILE_STEPS } from "./afterRestore";
import { testFakes } from "./testing/testEnv";
import { setup } from "./testing/testServer";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const SESSION = "11111111-2222-4333-8444-555555555555";

type Core = ReturnType<typeof setup>;

/** コアを起こし、控えを取り（before までの中身）、after を流してから、その控えに戻して起こし直す */
async function restoredAfter(before: (core: Core) => Promise<void>, after: (core: Core) => Promise<void>, provider?: AgentProvider) {
  vi.stubEnv("CLAUDE_CONFIG_DIR", tempDir());
  onTestFinished(() => void vi.unstubAllEnvs());
  const dataDir = tempDir();
  const sdk = fakeClaudeSdk();
  // 起こし直したコアでも同じ偽物を使う（ノートのフォルダ・時計が続く）
  const fakes = testFakes(dataDir);
  const first = setup({ dbFile: path.join(dataDir, "kickoff.db"), dataDir, fakes, claudeSdk: sdk, provider });
  await before(first);
  const backup = path.join(dataDir, "backup.db");
  first.k.db.prepare("VACUUM INTO ?").run(backup);
  const backupAt = Date.now();
  await after(first);
  const lastIds = first.k.db.prepare("SELECT name, seq FROM sqlite_sequence").all() as { name: string; seq: number }[];
  await first.close();
  const ctx: RestoreContext = { id: "20261223T010203Z", backupAt, decidedAt: Date.now() };
  const core = setup({
    dbFile: backup,
    dataDir,
    fakes,
    claudeSdk: sdk,
    provider,
    recoveredReason: "restored",
    beforeStart: (store) => repairRestoredDb(store.db, { id: ctx.id, kind: "restore", decidedAt: ctx.decidedAt }),
  });
  const repairFiles = (pending: readonly string[] = RESTORE_FILE_STEPS) => repairRestoredFiles(core.assembled.features, pending, ctx, core.k.log);
  return { core, ctx, dataDir, projectId: first.project.id, lastIds, repairFiles, trashDir: path.join(dataDir, "trash") };
}

const noteDirOf = (core: Core, projectName = "p") => path.join(core.noteFake.defaultDir, projectName);

test("控えのあとに進んだファイルを失わず、控えの時点の途中の仕事を続けない（始めて 3 日たっても）", async () => {
  const at = { restored: 0, running: 0, archived: 0, queued: 0, reserved: 0, choices: "", outside: "", session: "" };
  const { core, ctx, projectId, lastIds, repairFiles, trashDir, dataDir } = await restoredAfter(
    async (a) => {
      const params = { projectId: a.project.id };
      await a.api("POST /api/projects/:projectId/tasks", { params, body: { name: "控えのあとに進める" } });
      await a.api("POST /api/projects/:projectId/tasks", { params, body: { name: "そのまま" } });
      // 控えの前にゴミ箱へ入れたノート（控えのあとに戻す）と、そのノートのチャット
      fs.writeFileSync(path.join(noteDirOf(a), "n.md"), "ノート");
      at.restored = a.store.chats.create({ project_id: a.project.id, title: "ノートのチャット", provider: "claude", note_path: "n.md", status: "completed" }).id;
      const noteItem = await a.trashBin.putPath(path.join(noteDirOf(a), "n.md"), { projectId: a.project.id, details: { note: "n.md" } });
      a.store.chats.trash([at.restored], noteItem.id);
      // 途中の仕事
      at.running = a.store.chats.create({ project_id: a.project.id, title: "作業中", provider: "claude", status: "completed" }).id;
      at.archived = a.store.chats.create({ project_id: a.project.id, title: "止まったままアーカイブ", provider: "claude", status: "completed" }).id;
      at.queued = a.store.chats.create({ project_id: a.project.id, title: "送信待ち", provider: "claude", status: "completed" }).id;
      a.store.chats.update(at.running, { status: "running", session_id: SESSION });
      a.store.chats.setResumePending([at.archived], true);
      a.store.chats.archive(at.archived, true);
      a.k.db.prepare(`INSERT INTO chat_outbox (chat_id, later) VALUES (?, '[{"id":"q1","text":"次の指示"}]')`).run(at.queued);
      at.reserved = a.store.chats.create({ project_id: a.project.id, title: "移す予約", provider: "claude", status: "completed" }).id;
      const move = { ...newReservation({ to: { kind: "new", branch: "feat/x", base: null, path: "/w/feat-x", label: "新しいワークツリー（feat/x）" }, from: null, carry: false, new_chat: false, move_only: false }), stage: "made", work: { branch: "feat/x" } };
      a.k.db.prepare("INSERT INTO chat_outbox (chat_id, later) VALUES (?, ?)").run(at.reserved, JSON.stringify([{ id: "r1", text: "実装して", move }]));
      a.k.db.prepare("INSERT INTO chat_expiry_notices (chat_id, basis, listed_on, seen_days) VALUES (?, '2026-11-01T00:00:00.000Z', '2026-12-01', 6)").run(at.archived);
      // 会議の録音: 区切りが残っているものと、もう片付いたもの
      const recordings = createRecordingStore(a.k.db);
      const base = { place: { kind: "notes", project_id: a.project.id }, note_path: "会議.md", method: "local", language: "ja", model: "m", source: { kind: "mic" } } as unknown as Parameters<typeof recordings.insert>[0];
      recordings.insert({ ...base, recorder_id: "202612230100-aaaaaa" });
      recordings.insert({ ...base, recorder_id: "202612230200-bbbbbb" });
      // 4 日前に入れたまま、閉じていて片付けられていないもの
      at.choices = a.trashBin.addRecord({ project_id: a.project.id, kind: "project", label: "p", details: { choices: { ai_hidden: "delete" } }, trashed_at: new Date(Date.now() - 4 * DAY).toISOString() }).id;
      const projects = path.join(process.env.CLAUDE_CONFIG_DIR!, "projects");
      at.session = path.join(projects, a.project.repo_path.replace(/[^a-zA-Z0-9]/g, "-"), `${SESSION}.jsonl`);
      fs.mkdirSync(path.dirname(at.session), { recursive: true });
      fs.writeFileSync(at.session, "会話の記録");
      // 同じ名前のフォルダは、サブエージェントの記録
      fs.mkdirSync(at.session.replace(/\.jsonl$/, ""));
      fs.writeFileSync(path.join(at.session.replace(/\.jsonl$/, ""), "agent.jsonl"), "サブエージェントの記録");
    },
    async (a) => {
      const params = { projectId: a.project.id };
      const [noteItem] = a.trashBin.items.ofKind("file");
      await a.trashBin.restore(noteItem!.id);
      // 控えのあとにゴミ箱へ入れたファイルと、乗り換える前の会話記録
      at.outside = path.join(noteDirOf(a), "控えのあと.md");
      fs.writeFileSync(at.outside, "控えのあとに書いて消した");
      await a.trashBin.putPath(at.outside, { projectId: a.project.id });
      await a.trashBin.putPath(at.session, { projectId: a.project.id, kind: "session", companions: [at.session.replace(/\.jsonl$/, "")] });
      for (const name of ["202612230100-aaaaaa", "202612230300-cccccc"]) {
        fs.mkdirSync(path.join(a.k.paths.dataDir, MEETING_RECORDING_DATA_FOLDER, name), { recursive: true });
        fs.writeFileSync(path.join(a.k.paths.dataDir, MEETING_RECORDING_DATA_FOLDER, name, "1.wav"), "音声");
      }
      const root = path.join(noteDirOf(a), "_tasks");
      fs.utimesSync(path.join(root, "0002_そのまま", TASK_BACKUP_FILE), new Date(Date.now() - HOUR), new Date(Date.now() - HOUR));
      fs.writeFileSync(path.join(root, "0001_控えのあとに進める", TASK_BACKUP_FILE), "控えのあとの記録");
      const later = new Date(Date.now() + 1000);
      fs.utimesSync(path.join(root, "0001_控えのあとに進める", TASK_BACKUP_FILE), later, later);
      a.store.chats.create({ project_id: a.project.id, title: "控えのあとに作った", provider: "claude", status: "completed" });
      assert.ok((await a.api("GET /api/projects/:projectId/tasks", { params })).status === 200);
    },
  );
  const result = await repairFiles();
  assert.deepEqual(result.pending, []);

  // タスク: 新しい控えだけ、別の名前で残る
  const root = path.join(noteDirOf(core), "_tasks");
  const kept = `.kickoff-task.before-restore-${ctx.id}.json`;
  assert.equal(fs.readFileSync(path.join(root, "0001_控えのあとに進める", kept), "utf8"), "控えのあとの記録");
  assert.equal(fs.existsSync(path.join(root, "0002_そのまま", kept)), false);

  // 途中の仕事: 失敗と見せるだけで、再開は聞かず、送信待ちは止まり、7 日は数え直す
  assert.match(core.store.chats.get(at.running)!.error ?? "", /控えに戻した/);
  assert.equal((core.k.db.prepare("SELECT count(*) AS n FROM chats WHERE resume_pending = 1").get() as { n: number }).n, 0);
  assert.equal(core.store.outbox.get(at.queued)?.paused, true);
  // 作業場所を移す予約: 作りかけの情報を捨てて待つ（控えのあとに作り終えて使っているワークツリーを、片付けない）
  const reserved = core.store.outbox.get(at.reserved)?.later[0].move;
  assert.deepEqual([reserved?.stage, reserved?.wait, reserved?.work], ["waiting", "restarted", null]);
  assert.equal((core.k.db.prepare("SELECT count(*) AS n FROM chat_expiry_notices").get() as { n: number }).n, 0);

  // 会議の録音: どちらも続けず、行のない録音は場所を知らせる
  assert.deepEqual(createRecordingStore(core.k.db).unfinished(), []);
  assert.ok(result.leftovers.some((l) => l.path?.endsWith("202612230300-cccccc")));

  // 続き番号: 1 行もない表も含めて、控えのあとに配った ID より先へ
  const sequences = new Map((core.k.db.prepare("SELECT name, seq FROM sqlite_sequence").all() as { name: string; seq: number }[]).map((r) => [r.name, r.seq]));
  const auto = core.k.db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND sql LIKE '%AUTOINCREMENT%'").all() as { name: string }[];
  assert.ok(auto.length > 10);
  for (const { name } of auto) assert.ok((sequences.get(name) ?? 0) >= ctx.decidedAt, name);
  for (const { name, seq } of lastIds) assert.ok(sequences.get(name)! > seq, name);
  assert.ok(core.store.chats.create({ project_id: projectId, title: "戻したあと", provider: "claude", status: "completed" }).id > ctx.decidedAt);

  // ゴミ箱: まだ使う会話記録は元の場所へ、控えのあとに入れたものは別のフォルダへ。プロジェクトの「一緒に消す」は外れる
  assert.equal(fs.readFileSync(at.session, "utf8"), "会話の記録");
  assert.equal(fs.readFileSync(path.join(at.session.replace(/\.jsonl$/, ""), "agent.jsonl"), "utf8"), "サブエージェントの記録");
  const keptTrash = path.join(dataDir, `trash-kept-${ctx.id}`);
  const files = () => (fs.readdirSync(keptTrash, { recursive: true }) as string[]).filter((f) => f.endsWith(".md"));
  assert.equal(files().length, 1);
  assert.ok(result.leftovers.some((l) => l.path === keptTrash));
  assert.deepEqual(core.trashBin.items.get(at.choices)?.details, {});

  // 3 日たって片付けても、戻し済みのノートのチャットとよけたものが残る。日数は戻した時刻から数える
  core.trashClock.now = ctx.decidedAt + 2 * DAY;
  await core.trashBin.sweep();
  assert.ok(core.trashBin.items.get(at.choices));
  core.trashClock.now = ctx.decidedAt + 4 * DAY;
  core.trashBin.items.remove(at.choices);
  await core.trashBin.sweep();
  assert.equal(core.store.chats.get(at.restored)?.title, "ノートのチャット");
  assert.equal(fs.readFileSync(path.join(noteDirOf(core), "n.md"), "utf8"), "ノート");
  assert.equal(files().length, 1);
  assert.deepEqual(fs.existsSync(trashDir) ? fs.readdirSync(trashDir) : [], []);
});

test("直しの途中で落ちて流し直しても同じ結果になり、ゴミ箱の直しが済むまでは、時間がたっても何も消さない", async () => {
  const { core, ctx, repairFiles, trashDir, dataDir } = await restoredAfter(
    async () => {},
    async (a) => {
      for (const name of ["a.txt", "b.txt"]) {
        fs.writeFileSync(path.join(a.project.repo_path, name), name);
        await a.trashBin.putPath(path.join(a.project.repo_path, name), { projectId: a.project.id });
      }
    },
  );
  const waiting = fs.readdirSync(trashDir).sort();
  assert.equal(waiting.length, 2);
  core.trashBin.repairSources.useOrphanHomes(() => {
    throw new Error("わざと失敗");
  });
  assert.deepEqual((await repairFiles()).pending, ["trash"]);
  core.trashClock.now = ctx.decidedAt + 30 * DAY;
  await core.trashBin.sweep();
  await core.trashBin.list(core.project.id);
  assert.deepEqual(fs.readdirSync(trashDir).sort(), waiting);

  core.trashBin.repairSources.useOrphanHomes(() => null);
  assert.deepEqual(await repairFiles(["trash"]).then((r) => [r.pending, r.leftovers.length]), [[], 1]);
  assert.deepEqual(fs.readdirSync(path.join(dataDir, `trash-kept-${ctx.id}`)).sort(), waiting);
  assert.equal((await repairFiles(["trash"])).leftovers.length, 1);
});

test("AI の置き場で消すのを待つ会話は、戻した時刻から 3 日を数え直す。その間に「元に戻す」をすれば残り、しなければ消える", async () => {
  const provider = new CliProvider();
  for (const id of ["戻す", "そのまま"]) provider.alive.set(id, []);
  const { core, ctx, repairFiles } = await restoredAfter(
    async (a) => {
      for (const id of provider.alive.keys()) {
        a.trashBin.addRecord({ project_id: a.project.id, kind: "session", label: id, details: { session_id: id, provider: "codex", cwd: a.project.repo_path, cause: "unused", in_place: true } });
      }
      // 控えの時点で、もう期限が近い
      a.k.db.prepare("UPDATE trash_items SET trashed_at = ?").run(new Date(Date.now() - 3 * DAY + HOUR).toISOString());
    },
    // 控えのあとに戻した覚え（restored_sessions）は、控えに戻すとなくなる
    async (a) => void (await a.trashBin.restore(a.trashBin.items.ofKind("session").find((i) => i.label === "戻す")!.id)),
    provider,
  );
  assert.deepEqual((await repairFiles()).pending, []);
  core.trashClock.now = ctx.decidedAt + 2 * DAY;
  await core.trashBin.sweep();
  const rows = core.trashBin.items.ofKind("session");
  assert.deepEqual([rows.length, provider.asked], [2, []]);
  await core.trashBin.restore(rows.find((i) => i.label === "戻す")!.id);
  core.trashClock.now = ctx.decidedAt + 4 * DAY;
  await core.trashBin.sweep();
  assert.deepEqual([[...provider.alive.keys()], core.trashBin.items.ofKind("session")], [["戻す"], []]);
});

/** DB を控えに戻したあとに直す表（afterRestore.ts か、機能の組み立て・afterRestore が直す）と、控えの時点のままでよい表 */
const REPAIRED = ["chats", "chat_outbox", "chat_expiry_notices", "storage_job", "trash_items", "tasks", "meeting_recordings"];
const AS_IS = [
  "agent_sessions", "candidate_events", "candidate_items", "chat_event_search", "chat_events", "chat_groups", "chat_image_cache", "chat_image_hosts",
  "chat_provider_handoffs", "chat_provider_sessions", "chat_returned_drafts", "db_connections", "db_er_layouts", "db_prep_runs", "db_query_history", "devices", "file_snapshots",
  "github_ci_notices", "meeting_recording_note_ops", "meta", "note_image_cache", "note_image_hosts", "note_image_scopes", "note_missing_folders", "project_ai_defaults", "project_group_layout", "project_groups", "project_icons",
  "project_trust", "project_trust_mcps", "projects", "restored_sessions", "secrets", "session_cleanup_health", "session_disposals", "session_sources", "settings", "snippet_scopes", "snippets", "storage_results", "task_branch_settings", "task_branches", "task_chats", "task_events",
  "task_fix_record_findings", "task_fix_records", "task_github_links", "task_numbers", "task_prompts", "task_proposals", "task_refs", "task_review_finding_entries",
  "task_review_findings", "task_review_viewpoints", "task_reviews", "task_start_drafts", "task_step_lists", "task_steps", "task_waits", "task_work_chains", "worktree_bases", "worktree_cleanup_leftovers",
  "worktree_pr_dismissals", "worktrees",
];

test("どの表も、控えに戻したあとに直すか、そのままでよいかを決めてある（表を足したら、途中の仕事を持つかを見てどちらかに足す）", () => {
  const { k } = setup({ features: ["settings"] });
  const tables = (k.db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'chat_event_search_%'").all() as { name: string }[]).map((r) => r.name);
  assert.deepEqual(tables.sort(), [...REPAIRED, ...AS_IS].sort());
});

test("別の置き場: AI に見せないノートはその中でよけ、外付けの隠しフォルダのワークツリーは動かさず、どちらも場所を知らせる", async () => {
  const at = { hidden: "", external: "" };
  const { ctx, repairFiles, dataDir } = await restoredAfter(
    async (a) => void gitRepo({ dir: a.project.repo_path, files: { "a.txt": "a\n" } }),
    async (a) => {
      const note = path.join(tempDir(), "秘密.md");
      fs.writeFileSync(note, "見せない");
      at.hidden = a.trashBin.dirOf("ai_hidden_note");
      await a.trashBin.putPath(note, { projectId: a.project.id, kind: "ai_hidden_note" });
      at.external = path.join(`${fs.realpathSync(a.project.repo_path)}-worktrees`, ".kickoff-trash");
      fs.mkdirSync(path.join(at.external, "11111111-2222-4333-8444-666666666666", "item", "feat"), { recursive: true });
      fs.writeFileSync(path.join(at.external, "11111111-2222-4333-8444-666666666666", "item", "feat", "b.txt"), "b");
    },
  );
  const kept = path.join(at.hidden, `kept-${ctx.id}`);
  // 途中で落ちて流し直しても、同じ場所を知らせる
  for (let i = 0; i < 2; i++) {
    const { pending, leftovers } = await repairFiles();
    assert.deepEqual([pending, leftovers.map((l) => l.path)], [[], [kept, at.external]]);
  }
  const files = (fs.readdirSync(kept, { recursive: true }) as string[]).filter((f) => f.endsWith(".md"));
  assert.deepEqual([files.length, fs.readdirSync(at.external).length], [1, 1]);
  // AI が読める保存先の直下には出さない
  assert.equal(fs.existsSync(path.join(dataDir, `trash-kept-${ctx.id}`)), false);
});

test("置き場を読めないときは直し済みにせず、読めるようになった次の起動でよける", async () => {
  const { ctx, repairFiles, trashDir, dataDir } = await restoredAfter(
    async () => {},
    async (a) => {
      fs.writeFileSync(path.join(a.project.repo_path, "a.txt"), "a");
      await a.trashBin.putPath(path.join(a.project.repo_path, "a.txt"), { projectId: a.project.id });
    },
  );
  fs.chmodSync(trashDir, 0o000);
  onTestFinished(() => {
    if (fs.existsSync(trashDir)) fs.chmodSync(trashDir, 0o700);
  });
  assert.deepEqual((await repairFiles()).pending, ["trash"]);
  fs.chmodSync(trashDir, 0o700);
  assert.deepEqual((await repairFiles(["trash"])).pending, []);
  assert.equal(fs.readdirSync(path.join(dataDir, `trash-kept-${ctx.id}`)).length, 1);
});

test("書きかけで止まったタスクの記録の写しは、次の起動で写し直す", async () => {
  const { core, ctx, repairFiles } = await restoredAfter(
    async (a) => void (await a.api("POST /api/projects/:projectId/tasks", { params: { projectId: a.project.id }, body: { name: "進める" } })),
    async (a) => {
      const file = path.join(noteDirOf(a), "_tasks", "0001_進める", TASK_BACKUP_FILE);
      fs.writeFileSync(file, "控えのあとの記録");
      const later = new Date(Date.now() + 1000);
      fs.utimesSync(file, later, later);
    },
  );
  const folder = path.join(noteDirOf(core), "_tasks", "0001_進める");
  const kept = `.kickoff-task.before-restore-${ctx.id}.json`;
  fs.writeFileSync(path.join(folder, `${kept}.tmp`), "控え");
  assert.deepEqual((await repairFiles(["tasks"])).pending, []);
  assert.equal(fs.readFileSync(path.join(folder, kept), "utf8"), "控えのあとの記録");
  assert.equal(fs.existsSync(path.join(folder, `${kept}.tmp`)), false);
});
