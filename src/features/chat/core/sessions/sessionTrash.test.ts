// 使われなくなった AI の会話の片付けを、本物の組み立て（ゴミ箱・チャット・DB）で通す。AI だけ偽物（testing/cleanupCore.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { systemClock } from "@/foundation/core/clock";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { ScriptedProvider } from "@/features/ai/core/testing";
import { sessionLabel } from "./sessionTrash";
import { EXPIRED, HOUR, prepare } from "./testing/cleanupCore";

test("使われなくなった会話は、ゴミ箱の行だけを入れて 3 日待ち、正式な方法で消す。使っている会話・ほかの Kickoff が使う会話は消さない", async () => {
  const t = prepare();
  t.newChat(["gone", "shared", "kept"]);
  t.usedElsewhere(["shared"]);
  await t.trashBin.sweep();
  assert.deepEqual(t.rows(), [], "覚えたばかりのものは見ない");
  await t.sweepAfter(HOUR);
  assert.deepEqual([t.rows(), t.provider.asked, t.remembered()], [["会話記録「gone の話」"], [], ["kept"]]);
  const [row] = t.store.trash.ofKind("session");
  assert.deepEqual(row.details, { session_id: "gone", provider: "codex", cwd: t.project.repo_path, cause: "unused", in_place: true });
  await t.sweepAfter(HOUR);
  assert.equal(t.rows().length, 1, "2 行目を足さない");
  await t.sweepAfter(EXPIRED);
  assert.deepEqual([t.rows(), [...t.provider.alive.keys()]], [[], ["shared", "kept"]]);
});

test("ゴミ箱から戻した会話は、また片付けない。AI の側で消えたら、覚えも外す", async () => {
  const t = prepare();
  t.newChat(["a", "b"]);
  await t.sweepAfter(HOUR);
  const [row] = t.store.trash.ofKind("session");
  const res = await t.api("POST /api/trash/:itemId/restore", { params: { itemId: row.id }, body: {} });
  assert.deepEqual([res.status, res.body.path], [200, null]);
  await t.sweepAfter(EXPIRED);
  assert.deepEqual([t.rows(), t.provider.asked, t.store.sessionUse.isHeld("a")], [[], [], true]);
  t.provider.alive.delete("a");
  await t.sweepAfter(24 * HOUR);
  assert.equal(t.store.sessionUse.isHeld("a"), false);
});

test("もう片方の Kickoff の DB が読めなければ何も片付けず、続けて失敗し始めた時刻を覚える。3 日たった行も理由を付けて残す", async () => {
  const t = prepare();
  t.newChat(["a", "b", "c"]);
  await t.sweepAfter(HOUR);
  t.newChat(["d", "e"]);
  t.usedElsewhere("unreadable");
  await t.sweepAfter(EXPIRED);
  const since = t.store.cleanupHealth.get("sibling")?.since;
  assert.ok(since);
  await t.sweepAfter(HOUR);
  assert.equal(t.store.cleanupHealth.get("sibling")?.since, since);
  assert.deepEqual(t.store.trash.ofKind("session").map((r) => r.kept_reason), ["sibling_unreadable", "sibling_unreadable"]);
  assert.deepEqual([t.provider.asked, t.remembered()], [[], ["c", "d", "e"]]);
  t.usedElsewhere(["a"]);
  await t.sweepAfter(HOUR);
  assert.equal(t.store.cleanupHealth.get("sibling"), null);
  // もう片方が使っていた a は、行を外して手を引く（覚えにも戻さない）
  assert.deepEqual([t.provider.asked, t.rows(), t.remembered()], [["b"], ["会話記録「d の話」"], ["c", "e"]]);
});

test("写した会話と写し元の行が一緒に待っていたら、同じ片付けの中で写した会話 → 写し元の順に消す", async () => {
  const t = prepare();
  t.newChat(["source", "copy", "last"]);
  t.copied("copy", "source");
  await t.sweepAfter(HOUR);
  assert.equal(t.rows().length, 2);
  await t.sweepAfter(EXPIRED);
  assert.deepEqual([t.rows(), [...t.provider.alive.keys()], t.provider.asked], [[], ["last"], ["copy", "source"]]);
  assert.deepEqual(t.store.sessionSources.sourcesOf("copy"), []);
});

test("チャットを完全に消すと、その場で会話も消す。子が残る間は写し元を残し、子も消えたら、消す", async () => {
  const t = prepare();
  const parent = t.newChat(["p1", "p2"]);
  // いまの会話でなくても、記録に出てくる会話は一緒に消す
  t.store.events.add(parent.id, { type: "init", session_id: "p1" });
  const child = t.newChat(["c1"]);
  t.copied("c1", "p2");
  await t.api("DELETE /api/chats/:chatId", { params: { chatId: parent.id } });
  await t.api("DELETE /api/trash/:itemId", { params: { itemId: t.store.trash.ofChat(parent.id)!.id } });
  assert.deepEqual([[...t.provider.alive.keys()], t.remembered()], [["p2", "c1"], ["c1", "p2"]]);
  await t.sweepAfter(HOUR);
  assert.deepEqual(t.rows(), []);
  await t.api("DELETE /api/chats/:chatId", { params: { chatId: child.id } });
  await t.api("DELETE /api/trash/:itemId", { params: { itemId: t.store.trash.ofChat(child.id)!.id } });
  assert.deepEqual([[...t.provider.alive.keys()], t.remembered()], [["p2"], ["p2"]]);
  await t.sweepAfter(HOUR);
  await t.sweepAfter(EXPIRED);
  assert.deepEqual([[...t.provider.alive.keys()], t.remembered(), t.rows()], [[], [], []]);
});

test("チャットを完全に消したとき消せなかった会話は、覚えに残って次の片付けが拾う（CLI がないときも見失わない）", async () => {
  const t = prepare();
  const chat = t.newChat(["a"]);
  // 前からのチャットで、会話を覚えていない
  t.store.agentSessions.forget("a");
  t.provider.answer = () => "cli_missing";
  await t.api("DELETE /api/chats/:chatId", { params: { chatId: chat.id } });
  await t.api("DELETE /api/trash/:itemId", { params: { itemId: t.store.trash.ofChat(chat.id)!.id } });
  assert.deepEqual(t.remembered(), ["a"]);
  t.provider.answer = () => null;
  await t.sweepAfter(HOUR);
  await t.sweepAfter(EXPIRED);
  assert.deepEqual([[...t.provider.alive.keys()], t.remembered()], [[], []]);
});

test("プロジェクトを完全に消すと中の会話も消し、消せなかった会話はプロジェクトのない覚えに戻す", async () => {
  const t = prepare();
  t.newChat(["a", "b", "last"]);
  await t.sweepAfter(HOUR);
  t.provider.answer = (id) => (id === "a" ? null : "timeout");
  await t.api("DELETE /api/projects/:projectId", { params: { projectId: t.project.id } });
  const [item] = t.store.trash.ofKind("project");
  await t.api("POST /api/trash/purge", { body: { ids: [item.id] } });
  assert.equal(t.store.trash.ofKind("project").length, 0);
  assert.deepEqual([...t.provider.alive.keys()], ["b", "last"]);
  assert.deepEqual(t.store.db.prepare("SELECT session_id, project_id FROM agent_sessions ORDER BY session_id").all().map((r) => ({ ...r })), [{ session_id: "b", project_id: null }, { session_id: "last", project_id: null }]);
  t.provider.answer = () => null;
  await t.sweepAfter(HOUR);
  await t.sweepAfter(EXPIRED);
  assert.deepEqual([...t.provider.alive.keys()], []);
});

test("上限: 裏の片付けは CLI の失敗が 3 回続いたら打ち切り、次は試していないものから。利用者の「完全に消す」は全部を試す", async () => {
  const t = prepare();
  t.newChat(["1", "2", "3", "4", "5", "last"]);
  await t.sweepAfter(HOUR);
  t.provider.answer = () => "timeout";
  await t.sweepAfter(EXPIRED);
  assert.equal(t.provider.asked.length, 3);
  await t.sweepAfter(HOUR);
  assert.equal(new Set(t.provider.asked).size, 5);
  t.provider.asked.length = 0;
  const res = await t.api("POST /api/trash/purge", { body: { ids: t.store.trash.ofKind("session").map((r) => r.id) } });
  assert.deepEqual([t.provider.asked.length, res.body.purged, res.body.kept.length], [5, 0, 5]);
});

test("チャットを完全に消している途中の会話は、重なった毎時の片付けがゴミ箱の行に足さない", async () => {
  const t = prepare();
  const chat = t.newChat(["a"]);
  await t.sweepAfter(HOUR);
  const answer = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const remove = t.provider.sessionRemoval!.remove;
  t.provider.sessionRemoval!.remove = async (id, guards) => (started.resolve(), await answer.promise, remove(id, guards));
  await t.api("DELETE /api/chats/:chatId", { params: { chatId: chat.id } });
  const purging = t.api("DELETE /api/trash/:itemId", { params: { itemId: t.store.trash.ofChat(chat.id)!.id } });
  await started.promise;
  // 片付けは、消している途中のチャットの行の終わりを待つので、会話を行に足す所まで進んだかは、後ろに足した手で知る
  const stepped = Promise.withResolvers<void>();
  t.trashBin.addSweepStep(async () => stepped.resolve());
  const swept = t.sweepAfter(HOUR);
  await stepped.promise;
  assert.deepEqual([t.rows(), t.remembered()], [[], ["a"]]);
  answer.resolve();
  await Promise.all([purging, swept]);
  await t.sweepAfter(HOUR);
  assert.deepEqual([t.rows(), t.remembered(), [...t.provider.alive.keys()]], [[], [], []]);
});

test("親のチャットを完全に消すと、先にゴミ箱へ入れた子の AI の会話も消える（写した子が先、写し元の親が後）", async () => {
  const t = prepare();
  const parent = t.newChat(["p"]);
  const child = t.newChat(["c"], parent.id);
  t.copied("c", "p");
  for (const { id } of [child, parent]) await t.api("DELETE /api/chats/:chatId", { params: { chatId: id } });
  const res = await t.api("DELETE /api/trash/:itemId", { params: { itemId: t.store.trash.ofChat(parent.id)!.id } });
  assert.deepEqual(res.body, { purged: 1, released: 0, kept: [] });
  assert.deepEqual([[...t.provider.alive.keys()], t.provider.asked, t.remembered(), t.store.trash.ofChat(child.id)], [[], ["c", "p"], [], null]);
});

test("長い記録を消している途中で終わっても、使っていた会話は全部覚えに残り、次の片付けが拾える", async () => {
  const t = prepare();
  const chat = t.newChat(["old", "now"]);
  for (let i = 0; i < 250; i++) t.store.events.add(chat.id, { type: "text", text: `発言 ${i}` });
  t.store.events.add(chat.id, { type: "init", session_id: "old" });
  // 会話の覚えを始める前からあるチャット
  t.store.db.exec("DELETE FROM agent_sessions");
  await t.api("DELETE /api/chats/:chatId", { params: { chatId: chat.id } });
  const stopped = assert.rejects(t.trashBin.purge(t.store.trash.ofChat(chat.id)!), { name: "AbortError" });
  t.trashBin.close();
  await stopped;
  assert.equal(t.store.events.sessionRecords(chat.id).length, 0, "会話の ID のある記録は、もう消えている");
  assert.deepEqual([t.remembered(), t.provider.asked], [["now", "old"], []]);
});

test("一覧から選んで片付けた会話記録は、一度戻しても、また選んで片付けられる", async () => {
  const dir = tempDir();
  const SID = "00000000-0000-4000-8000-000000000001";
  const file = path.join(dir, `${SID}.jsonl`);
  fs.writeFileSync(file, "{}");
  const provider = new ScriptedProvider(async () => ({ status: "completed", sessionId: null }));
  const info = { sessionId: SID, file, size: 1, modifiedAt: "", cwd: null, firstPrompt: null };
  const t = setup({ features: ["chat"], provider: Object.assign(provider, { sessions: { list: async () => (fs.existsSync(file) ? [info] : []) } }) });
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await t.api("POST /api/orphan-sessions/trash", { body: { session_ids: [SID] } })).body, { trashed: 1 });
    const [row] = t.store.trash.ofKind("session");
    assert.equal(row.session_cause, "picked");
    await t.api("POST /api/trash/:itemId/restore", { params: { itemId: row.id }, body: {} });
    assert.ok(fs.existsSync(file) && t.store.sessionUse.isHeld(SID));
  }
});

test("消す仕組みを外した AI では、待っている行を消さずに残し、新しい行も足さない", async () => {
  const t = prepare();
  t.newChat(["a", "b", "last"]);
  await t.sweepAfter(HOUR);
  t.newChat(["c", "d"]);
  t.provider.sessionRemoval = undefined;
  await t.sweepAfter(EXPIRED);
  assert.deepEqual(t.store.trash.ofKind("session").map((r) => r.kept_reason), ["cleanup_off", "cleanup_off"]);
  assert.deepEqual(t.remembered(), ["c", "d", "last"]);
});

test("会話記録のファイルを持つ AI（Claude）は、ファイルをゴミ箱へ移す。写し元は、写した会話の行が消えてから片付ける", async () => {
  const dir = tempDir();
  const fileOf = (id: string) => path.join(dir, `${id}.jsonl`);
  class FileProvider extends ScriptedProvider {
    readonly sessions = {
      info: async (id: string) => (fs.existsSync(fileOf(id)) ? { sessionId: id, file: fileOf(id), size: 1, modifiedAt: "", cwd: dir, firstPrompt: "ログインを直して" } : null),
      discard: async (ids: string[], _cwds: string[], trash: (file: string) => Promise<void>) => {
        for (const id of ids) await trash(fileOf(id));
        return ids.length;
      },
    };
  }
  const time = { now: Date.now() };
  const t = setup({ features: ["chat"], provider: new FileProvider(async () => ({ status: "completed", sessionId: null })), clock: { ...systemClock, now: () => time.now }, chat: { sessionsElsewhere: () => new Set() } });
  const sweepAfter = (ms: number) => ((time.now += ms), (t.trashClock.now += ms), t.trashBin.sweep());
  const chat = t.store.chats.create({ project_id: t.project.id, title: "c", provider: "claude", status: "completed" });
  for (const id of ["source", "copy", "lost", "last"]) {
    if (id !== "lost") fs.writeFileSync(fileOf(id), "{}");
    t.store.chats.update(chat.id, { session_id: id });
  }
  t.store.sessionSources.add("copy", { source_id: "source", source_provider: "claude", source_cwd: dir });
  // 写し元の覚えがまだない、前からの会話
  t.store.agentSessions.forget("source");
  await sweepAfter(HOUR);
  const [row] = t.store.trash.ofKind("session");
  assert.deepEqual([row.label, row.session_cause, row.origin], ["会話記録「ログインを直して」", "unused", fs.realpathSync(dir) === dir ? fileOf("copy") : row.origin]);
  assert.deepEqual([fs.existsSync(fileOf("copy")), fs.existsSync(fileOf("source"))], [false, true]);
  await sweepAfter(EXPIRED);
  assert.equal(t.store.trash.ofKind("session").length, 0);
  assert.ok(t.store.agentSessions.has("source"));
  await sweepAfter(HOUR);
  assert.equal(fs.existsSync(fileOf("source")), false);
  assert.ok(fs.existsSync(fileOf("last")));
});

test("ゴミ箱の名前: 最初の発言の 1 行目を 40 文字まで添える", () => {
  assert.equal(sessionLabel(null), "会話記録");
  assert.equal(sessionLabel("a".repeat(50) + "\n2 行目"), `会話記録「${"a".repeat(40)}…」`);
});

test("片付けられていない会話の知らせ: 消す時刻を 1 日過ぎても消せないものを AI と理由ごとに数え、参照の待ちと、過ぎたばかりのものは数えない", async () => {
  const t = prepare();
  t.newChat(["a", "b", "waiting", "last"]);
  const troubles = async () => (await t.api("GET /api/session-cleanup")).body;
  t.provider.answer = (id) => (id === "waiting" ? "referenced" : "unknown_answer");
  await t.sweepAfter(HOUR);
  await t.sweepAfter(EXPIRED);
  assert.deepEqual([t.rows().length, await troubles()], [3, { stuck: [], background: [], sibling_since: null }]);
  await t.sweepAfter(24 * HOUR);
  assert.deepEqual(await troubles(), { stuck: [{ provider: "codex", reason: "unknown_answer", count: 2 }], background: [], sibling_since: null });
  t.usedElsewhere("unreadable");
  await t.sweepAfter(HOUR);
  assert.equal((await troubles()).sibling_since, null, "読めなくなったばかりでは知らせない");
  await t.sweepAfter(24 * HOUR);
  assert.deepEqual(await troubles(), { stuck: [], background: [], sibling_since: t.store.cleanupHealth.get("sibling")?.since });
  // 読めるようになれば、片付けるものがなくても知らせをやめる
  t.usedElsewhere(["a", "b", "waiting"]);
  await t.sweepAfter(HOUR);
  t.usedElsewhere("unreadable");
  t.store.cleanupHealth.note("sibling", "sibling_unreadable", "2026-01-01T00:00:00.000Z");
  await t.sweepAfter(HOUR);
  assert.ok((await troubles()).sibling_since);
  t.usedElsewhere([]);
  await t.sweepAfter(HOUR);
  assert.equal((await troubles()).sibling_since, null);
});

test("片付けられていない会話の知らせ: 裏で使った一時の会話が 1 日たっても消せなければ、ゴミ箱に行がなくても知らせる", async () => {
  const t = prepare();
  t.provider.answer = () => "unknown_answer";
  t.store.db.prepare("INSERT INTO session_disposals (provider, session_id, leftover_only, created_at) VALUES ('gemini', 'temp', 0, ?)").run(new Date(t.trashClock.now).toISOString());
  const background = async () => (await t.api("GET /api/session-cleanup")).body.background;
  await t.sweepAfter(2 * HOUR);
  assert.deepEqual(await background(), []);
  await t.sweepAfter(24 * HOUR);
  assert.deepEqual(await background(), [{ provider: "gemini", count: 1 }]);
});
