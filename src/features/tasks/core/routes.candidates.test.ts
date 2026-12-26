// API のテスト: タスク候補の記録（入れた・名前や見出しを変えたのが人か AI か。「＋」とノートの一覧・Finder・チャットの文から。付いていく・消える・
// 入れ直すと引き継がない・タスク化すると記録へ写す・控え）。AI が入れた・動かしたものは tools.proposals.test.ts、ほかのプロジェクトへ運ぶのは routes.transfer.test.ts、
// 前の候補の状態・確かめを引き継がないのは routes.candidateLeftovers.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { CandidateItem, TaskBoard, TaskDetail } from "@shared/tasks/types";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { until } from "@/foundation/core/testing/until";
import { setup } from "@/app/core/testing/testServer";

/** タスクの機能だけを組み立て、タスク候補の操作とノートの操作を返す */
function setupCandidate() {
  const clock = manualClock();
  const t = setup({ features: ["tasks"], clock });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "_tasks");
  const add = async (title: string, heading?: string) => (await t.api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title, heading } })).body as CandidateItem;
  const board = async () => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body as TaskBoard;
  const itemOf = async (rel: string) => (await board()).candidates.find((i) => i.path === rel);
  const moveNote = (from: string, to: string) => t.api("POST /api/projects/:projectId/notes/move", { params: { projectId }, body: { from, to } });
  const createNote = (file: string, dir = false) => t.api("POST /api/projects/:projectId/notes", { params: { projectId }, body: { path: file, dir } });
  const trashNote = (file: string) => t.api("DELETE /api/projects/:projectId/note", { params: { projectId }, query: { path: file } });
  /** 記録の [人か AI か, 種類と中身] */
  const eventsOf = (item: CandidateItem | undefined) => item?.events.map((e) => [e.actor, e.detail]);
  const readBackup = () => JSON.parse(fs.readFileSync(path.join(root, "_candidates", ".kickoff-candidate.json"), "utf8"));
  return { ...t, clock, projectId, root, add, board, itemOf, moveNote, createNote, trashNote, eventsOf, readBackup };
}

test("「＋」で入れた候補は人が入れたと残り、控えにも書く。外（Finder など）でファイルを置いた候補は記録なし", async () => {
  const { add, itemOf, root, eventsOf, readBackup } = setupCandidate();
  const added = await add("思いつき", "アイデア");
  assert.equal(added.added_by, "user");
  assert.deepEqual(eventsOf(added), [["user", { kind: "added", path: "アイデア/思いつき.md" }]]);
  assert.equal(added.events[0].created_at, "2026-01-01T00:00:00.000Z");
  assert.deepEqual(eventsOf(await itemOf("アイデア/思いつき.md")), eventsOf(added));
  await until(() => fs.existsSync(path.join(root, "_candidates", ".kickoff-candidate.json")) && readBackup().events.length === 1);
  assert.deepEqual(readBackup().events, [{ path: "アイデア/思いつき.md", actor: "user", at: "2026-01-01T00:00:00.000Z", detail: { kind: "added", path: "アイデア/思いつき.md" } }]);

  fs.writeFileSync(path.join(root, "_candidates", "外で置いた.md"), "");
  const outside = await itemOf("外で置いた.md");
  assert.equal(outside?.added_by, null);
  assert.deepEqual(outside?.events, []);
});

test("ノートの一覧で名前・見出しを変えると、記録は付いていき、人が変えた記録が足される（見出しのフォルダごとなら中の候補ごと）。ゴミ箱へ入れると記録も消える", async () => {
  const { add, itemOf, moveNote, trashNote, eventsOf } = setupCandidate();
  await add("案");
  assert.equal((await moveNote("_tasks/_candidates/案.md", "_tasks/_candidates/見出し/別の名前.md")).status, 200);
  const moved = await itemOf("見出し/別の名前.md");
  assert.equal(moved?.added_by, "user");
  assert.deepEqual(eventsOf(moved), [
    ["user", { kind: "added", path: "案.md" }],
    ["user", { kind: "moved", from: "案.md", to: "見出し/別の名前.md" }],
  ]);
  // 見出しのフォルダごと動かすと、中の候補ごとに付いていき、見出しを変えた記録が足される
  await add("二つ目", "見出し");
  assert.equal((await moveNote("_tasks/_candidates/見出し", "_tasks/_candidates/改めた見出し")).status, 200);
  assert.deepEqual(eventsOf(await itemOf("改めた見出し/別の名前.md")), [
    ["user", { kind: "added", path: "案.md" }],
    ["user", { kind: "moved", from: "案.md", to: "見出し/別の名前.md" }],
    ["user", { kind: "moved", from: "見出し/別の名前.md", to: "改めた見出し/別の名前.md" }],
  ]);
  assert.deepEqual(eventsOf(await itemOf("改めた見出し/二つ目.md")), [
    ["user", { kind: "added", path: "見出し/二つ目.md" }],
    ["user", { kind: "moved", from: "見出し/二つ目.md", to: "改めた見出し/二つ目.md" }],
  ]);
  assert.equal((await trashNote("_tasks/_candidates/改めた見出し/別の名前.md")).status, 200);
  assert.equal(await itemOf("改めた見出し/別の名前.md"), undefined);
  // 同じ名前で入れ直しても、ゴミ箱へ入れた候補の記録は出ない
  const again = await add("別の名前", "改めた見出し");
  assert.equal(again.events.length, 1);
});

test("外で消した候補と同じ名前で入れ直すと、前の候補の記録は引き継がない。動かした先にあった古い記録も付けない", async () => {
  const { add, root, itemOf, moveNote, eventsOf, clock } = setupCandidate();
  const first = await add("候補");
  fs.rmSync(path.join(root, "_candidates", "候補.md"));
  await clock.advance(1000);
  const again = await add("候補");
  assert.deepEqual(eventsOf(again), [["user", { kind: "added", path: "候補.md" }]]);
  assert.notEqual(again.events[0].id, first.events[0].id);
  assert.equal(again.events[0].created_at, "2026-01-01T00:00:01.000Z");

  // 外で消した「残り.md」の記録は、あとから同じ名前へ動かしてきた候補に付けない
  await add("残り");
  fs.rmSync(path.join(root, "_candidates", "残り.md"));
  await add("動かす");
  assert.equal((await moveNote("_tasks/_candidates/動かす.md", "_tasks/_candidates/残り.md")).status, 200);
  assert.deepEqual(eventsOf(await itemOf("残り.md")), [
    ["user", { kind: "added", path: "動かす.md" }],
    ["user", { kind: "moved", from: "動かす.md", to: "残り.md" }],
  ]);
});

test("候補をタスク化すると、記録が元の人と時刻のまま 1 件の画面の記録に入り、そのあとに作ったことが続く。タスク候補の記録は消える", async () => {
  const { api, projectId, add, board, moveNote, clock, eventsOf } = setupCandidate();
  await add("通知の音を選べる", "設定");
  await clock.advance(60_000);
  await moveNote("_tasks/_candidates/設定/通知の音を選べる.md", "_tasks/_candidates/設定/通知の音.md");
  await clock.advance(60_000);
  const made = await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { from_candidate: "設定/通知の音.md" } });
  assert.equal(made.status, 201);
  const events = (made.body as TaskDetail).events;
  assert.deepEqual(
    events.map((e) => [e.actor, e.created_at, e.detail]),
    [
      ["user", "2026-01-01T00:00:00.000Z", { kind: "candidate_added", path: "設定/通知の音を選べる.md" }],
      ["user", "2026-01-01T00:01:00.000Z", { kind: "candidate_moved", from: "設定/通知の音を選べる.md", to: "設定/通知の音.md" }],
      ["user", "2026-01-01T00:02:00.000Z", { kind: "created", from_candidate: "設定/通知の音.md" }],
    ],
  );
  assert.deepEqual((await board()).candidates, []);
  // 同じ名前で入れ直しても、タスク化した候補の記録は出ない
  assert.deepEqual(eventsOf(await add("通知の音", "設定")), [["user", { kind: "added", path: "設定/通知の音.md" }]]);
});

test("ノートの一覧で作る・タスク候補のフォルダの外から動かし入れる・Finder から入れる・チャットの文から作ると、人が入れたと残る（フォルダごとなら中の候補ごと）", async () => {
  const { api, projectId, store, createNote, moveNote, itemOf, eventsOf } = setupCandidate();
  assert.equal((await createNote("_tasks/_candidates/作った.md")).status, 201);
  assert.equal((await itemOf("作った.md"))?.added_by, "user");
  assert.deepEqual(eventsOf(await itemOf("作った.md")), [["user", { kind: "added", path: "作った.md" }]]);

  await createNote("メモ/外の案.md");
  await createNote("メモ/束/一つ目.md");
  await createNote("メモ/束/中/二つ目.md");
  assert.equal((await moveNote("メモ/外の案.md", "_tasks/_candidates/外の案.md")).status, 200);
  assert.deepEqual(eventsOf(await itemOf("外の案.md")), [["user", { kind: "added", path: "外の案.md" }]]);
  assert.equal((await moveNote("メモ/束", "_tasks/_candidates/束")).status, 200);
  assert.deepEqual(eventsOf(await itemOf("束/一つ目.md")), [["user", { kind: "added", path: "束/一つ目.md" }]]);
  assert.deepEqual(eventsOf(await itemOf("束/中/二つ目.md")), [["user", { kind: "added", path: "束/中/二つ目.md" }]]);

  const outside = tempDir();
  fs.mkdirSync(path.join(outside, "落とした束"));
  fs.writeFileSync(path.join(outside, "落とした.md"), "");
  fs.writeFileSync(path.join(outside, "落とした束", "中の案.md"), "");
  const imported = await api("POST /api/projects/:projectId/notes/import", {
    params: { projectId },
    body: { sources: [path.join(outside, "落とした.md"), path.join(outside, "落とした束")], dir: "_tasks/_candidates", copy: false },
  });
  assert.equal(imported.status, 200);
  assert.equal((await itemOf("落とした.md"))?.added_by, "user");
  assert.equal((await itemOf("落とした束/中の案.md"))?.added_by, "user");

  const chat = store.chats.create({ project_id: projectId, title: "相談", provider: "claude", status: "completed" });
  const fromChat = await api("POST /api/projects/:projectId/notes/from-chat", {
    params: { projectId },
    body: { chat_id: chat.id, text: "思いついたこと", summarize: false, append_to: null, folder: "_tasks/_candidates" },
  });
  assert.equal(fromChat.status, 201);
  assert.equal((await itemOf("相談 チャットノート1.md"))?.added_by, "user");
});

test("candidates/move: 名前を変えると状態と記録が付いていく。80 文字で切る。ない候補は 404・同じ名前は 409・空は 400", async () => {
  const { api, projectId, add, itemOf, eventsOf } = setupCandidate();
  const rename = (from: string, title: string) => api("POST /api/projects/:projectId/candidates/move", { params: { projectId }, body: { path: from, title } });
  await add("案", "設計");
  await add("別", "設計");
  assert.equal((await api("PATCH /api/projects/:projectId/candidates", { params: { projectId }, body: { path: "設計/案.md", state: "done" } })).status, 200);

  const renamed = await rename("設計/案.md", "通知の:音");
  assert.ok(renamed.status < 300);
  const item = renamed.body as CandidateItem;
  assert.deepEqual([item.path, item.name, item.heading, item.state], ["設計/通知の-音.md", "通知の-音", "設計", "done"]);
  assert.deepEqual(eventsOf(item)?.at(-1), ["user", { kind: "moved", from: "設計/案.md", to: "設計/通知の-音.md" }]);
  assert.equal(await itemOf("設計/案.md"), undefined);

  assert.equal((await rename("設計/案.md", "x")).status, 404);
  assert.equal((await rename("設計/通知の-音.md", "別")).status, 409);
  assert.equal((await rename("設計/通知の-音.md", " ")).status, 400);
  assert.equal(((await rename("設計/別.md", "長".repeat(200))).body as CandidateItem).name, "長".repeat(80));
});

test("numbered で入れると、同じ名前があれば番号を付ける（完了の候補も数える）。ないフォルダの中には作らずに断る", async () => {
  const { api, projectId, add, root } = setupCandidate();
  const make = (heading?: string) => api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "無題のタスク候補", heading, numbered: true } });
  const pathOf = async (heading?: string) => ((await make(heading)).body as CandidateItem).path;
  assert.equal(await pathOf(), "無題のタスク候補.md");
  await api("PATCH /api/projects/:projectId/candidates", { params: { projectId }, body: { path: "無題のタスク候補.md", state: "done" } });
  // 一度にいくつ頼まれても、別の番号になる。重なったときの作り直し（candidateNumbering.ts）の回数より多く頼み、1 つずつ行う（s.serial）ことも見る
  const all = await Promise.all(Array.from({ length: 12 }, () => pathOf()));
  assert.deepEqual(new Set(all), new Set(Array.from({ length: 12 }, (_, i) => `無題のタスク候補-${i + 2}.md`)));

  await add("案", "設計");
  assert.equal(await pathOf("設計"), "設計/無題のタスク候補.md");
  assert.equal((await make("前の名前")).status, 404);
  assert.equal(fs.existsSync(path.join(root, "_candidates", "前の名前")), false);
});
