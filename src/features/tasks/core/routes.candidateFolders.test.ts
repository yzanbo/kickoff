// API と AI のツールのテスト: タスク候補の中のフォルダ（見出し）を作る・名前を変える（中の候補と記録が付いていく）・中の候補ごとゴミ箱へ入れる
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { CandidateItem, TaskBoard } from "@shared/tasks/types";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { sendAndWait } from "@/features/chat/core/testing";
import { setup, watchTools } from "@/app/core/testing/testServer";

/** タスクの機能だけを組み立て、フォルダの操作と、チャットから AI のツールを呼ぶ形を返す */
function setupFolders() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const candidateDir = path.join(t.noteFake.defaultDir, t.project.name, "_tasks", "_candidates");
  const addFolder = (heading: string, numbered?: boolean) => t.api("POST /api/projects/:projectId/candidate-folders", { params: { projectId }, body: { heading, numbered } });
  const renameFolder = (heading: string, name: string) => t.api("PATCH /api/projects/:projectId/candidate-folders", { params: { projectId }, body: { heading, name } });
  const add = async (title: string, heading?: string) => (await t.api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title, heading } })).body as CandidateItem;
  const board = async () => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body as TaskBoard;
  const tools = watchTools(t, t.mcpTools);
  const chatWithTools = async () => {
    await sendAndWait(t, { projectId, text: "x" });
    const servers = tools.lastTools();
    return (name: string, args: Record<string, unknown> = {}) => tools.call(name, args, servers);
  };
  return { ...t, projectId, candidateDir, addFolder, renameFolder, add, board, chatWithTools };
}

test("フォルダを作る: 空でも一覧に出し、使えない文字は置き換える。同じ名前は 409・空の名前は 400", async () => {
  const { addFolder, board, candidateDir } = setupFolders();
  const made = await addFolder("設計/画面:案");
  assert.equal(made.status, 201);
  assert.deepEqual(made.body, { heading: "設計/画面-案" });
  assert.equal(fs.statSync(path.join(candidateDir, "設計", "画面-案")).isDirectory(), true);
  assert.deepEqual((await board()).candidate_headings, ["設計", "設計/画面-案"]);
  assert.equal((await addFolder("設計")).status, 409);
  assert.equal((await addFolder(" / ")).status, 400);
});

test("フォルダの名前を変える: 同じ親の中のまま変え、中の候補と記録が付いていく。ないフォルダは 404・同じ名前があれば 409", async () => {
  const { addFolder, renameFolder, add, board } = setupFolders();
  await add("案", "設計/画面");
  await addFolder("設計/別");
  const renamed = await renameFolder("設計/画面", "見た目");
  assert.equal(renamed.status, 200);
  assert.deepEqual(renamed.body, { heading: "設計/見た目" });
  const item = (await board()).candidates.find((i) => i.path === "設計/見た目/案.md");
  assert.deepEqual(
    item?.events.map((e) => [e.actor, e.detail.kind]),
    [
      ["user", "added"],
      ["user", "moved"],
    ],
  );
  assert.deepEqual((await renameFolder("設計/見た目", "見た目")).body, { heading: "設計/見た目" });
  assert.equal((await renameFolder("ない", "x")).status, 404);
  assert.equal((await renameFolder("設計/見た目", "別")).status, 409);
});

test("edit_candidate のフォルダの操作: 作る・名前を変える・中の候補ごとゴミ箱へ（記録は AI。ないフォルダは断る）", async () => {
  const { add, board, candidateDir, chatWithTools } = setupFolders();
  const call = await chatWithTools();
  assert.match(await call("edit_candidate", { kind: "add_folder", heading: "整理" }), /タスク候補のフォルダ「整理」を作りました/);
  await add("候補", "整理");
  await assert.rejects(call("edit_candidate", { kind: "rename_folder", heading: "整理" }), /name が要ります/);
  assert.match(await call("edit_candidate", { kind: "rename_folder", heading: "整理", name: "あとで" }), /「整理」を「あとで」に変えました/);
  assert.deepEqual(
    (await board()).candidates.find((i) => i.path === "あとで/候補.md")?.events.map((e) => e.actor),
    ["user", "ai"],
  );
  await assert.rejects(call("edit_candidate", { kind: "trash_folder", heading: "ない" }), /「ない」はありません/);
  assert.match(await call("edit_candidate", { kind: "trash_folder", heading: "あとで" }), /中の候補ごと Kickoff のゴミ箱へ入れました/);
  assert.equal(fs.existsSync(path.join(candidateDir, "あとで")), false);
  const after = await board();
  assert.deepEqual([after.candidates, after.candidate_headings], [[], []]);
});

test("Finder で付けた、使える形にそろえると変わる名前のフォルダ（全角の空白・長い名前）も、一覧に見えているそのフォルダを指す", async () => {
  const { addFolder, renameFolder, add, board, candidateDir, chatWithTools } = setupFolders();
  const spaced = "画面\u3000案";
  const long = "長".repeat(90);
  fs.mkdirSync(path.join(candidateDir, spaced), { recursive: true });
  fs.mkdirSync(path.join(candidateDir, long));

  // 中に候補・フォルダを作る（そろえた名前の別のフォルダはできない）
  assert.equal((await add("候補", spaced)).path, `${spaced}/候補.md`);
  assert.deepEqual((await addFolder(`${spaced}/中`)).body, { heading: `${spaced}/中` });
  assert.equal((await add("候補", long)).heading, long);
  const call = await chatWithTools();
  await call("edit_candidate", { kind: "add", title: "AI の候補", heading: spaced });
  assert.deepEqual(fs.readdirSync(candidateDir).filter((n) => !n.startsWith(".")).sort(), [long, spaced].sort());
  assert.deepEqual(fs.readdirSync(path.join(candidateDir, spaced)).sort(), ["AI の候補.md", "中", "候補.md"].sort());

  // 名前を変えられる。新しく付ける名前だけは、使える形にそろえる
  assert.deepEqual((await renameFolder(`${spaced}/中`, "奥\u3000の:案")).body, { heading: `${spaced}/奥 の-案` });
  assert.deepEqual((await renameFolder(long, "短い")).body, { heading: "短い" });
  assert.deepEqual((await board()).candidate_headings, ["短い", spaced, `${spaced}/奥 の-案`].sort((a, b) => a.localeCompare(b, "ja")));
});

test("空白だけの名前のフォルダは、親のフォルダに読み替えない（名前の変更・ゴミ箱はそのフォルダだけ。なければ 404 で、何も作らない）", async () => {
  const { addFolder, renameFolder, add, board, candidateDir, chatWithTools } = setupFolders();
  const blank = "\u3000";
  await add("案", "画面");
  for (const res of [await renameFolder(`画面/${blank}`, "x"), await addFolder(`画面/${blank}/中`), await addFolder(`画面/${blank}/中`, true)]) assert.equal(res.status, 404);
  const call = await chatWithTools();
  await assert.rejects(call("edit_candidate", { kind: "trash_folder", heading: `画面/${blank}` }), /はありません/);
  await assert.rejects(call("edit_candidate", { kind: "add", title: "候補", heading: `画面/${blank}` }), /はありません/);

  fs.mkdirSync(path.join(candidateDir, "画面", blank));
  assert.equal((await addFolder(`画面/${blank}/中`)).status, 400);
  await call("edit_candidate", { kind: "trash_folder", heading: `画面/${blank}` });
  assert.deepEqual(fs.readdirSync(path.join(candidateDir, "画面")), ["案.md"]);
  fs.mkdirSync(path.join(candidateDir, "画面", blank));
  assert.deepEqual((await renameFolder(`画面/${blank}`, "奥")).body, { heading: "画面/奥" });
  assert.deepEqual((await board()).candidate_headings, ["画面", "画面/奥"]);
});

test("大文字・小文字や濁点の分け方だけが違う名前で指しても、ディスクの名前のフォルダに入れ、記録と状態が付く", async () => {
  const { api, projectId, addFolder, add, board, candidateDir, chatWithTools } = setupFolders();
  const design = "デザイン".normalize("NFD");
  fs.mkdirSync(path.join(candidateDir, design, "UI"), { recursive: true });
  const call = await chatWithTools();
  await call("edit_candidate", { kind: "add", title: "AI の候補", heading: "デザイン/ui" });
  assert.equal((await add("人の候補", "デザイン")).path, `${design}/人の候補.md`);
  assert.deepEqual((await addFolder("デザイン/ui/中")).body, { heading: `${design}/UI/中` });

  await add("済み");
  assert.equal((await api("PATCH /api/projects/:projectId/candidates", { params: { projectId }, body: { path: "済み.md", state: "done" } })).status, 200);
  await call("edit_candidate", { kind: "move", path: "済み.md", heading: "デザイン/ui" });
  const { candidates, candidate_headings } = await board();
  const of = (rel: string) => candidates.find((i) => i.path === `${design}/${rel}`);
  assert.equal(of("UI/AI の候補.md")?.added_by, "ai");
  assert.equal(of("UI/済み.md")?.state, "done");
  assert.deepEqual(candidate_headings, [design, `${design}/UI`, `${design}/UI/中`]);
});

test("ノートの移動で、行き先のフォルダの書き方が違い、名前も変わっても、候補の状態と記録が付いていく", async () => {
  const { api, projectId, add, board } = setupFolders();
  await add("案", "UI");
  await api("PATCH /api/projects/:projectId/candidates", { params: { projectId }, body: { path: "UI/案.md", state: "done" } });
  const at = (rel: string) => `_tasks/_candidates/${rel}`;
  assert.deepEqual((await api("POST /api/projects/:projectId/notes/move", { params: { projectId }, body: { from: at("UI/案.md"), to: at("ui/案2.md") } })).body, { path: at("UI/案2.md") });
  assert.deepEqual(
    (await board()).candidates.map((i) => [i.path, i.state, i.added_by]),
    [["UI/案2.md", "done", "user"]],
  );
});

test("新しい名前・タイトルが空白と「.」だけなら、「無題のノート」にせずに断る", async () => {
  const { api, projectId, add, renameFolder, board, chatWithTools } = setupFolders();
  await add("案", "画面");
  const call = await chatWithTools();
  assert.equal((await renameFolder("画面", "..")).status, 400);
  assert.equal((await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: ". ." } })).status, 400);
  await assert.rejects(call("edit_candidate", { kind: "rename_folder", heading: "画面", name: ".." }), /名前を入れてください/);
  await assert.rejects(call("edit_candidate", { kind: "move", path: "画面/案.md", title: ".." }), /タイトルを入れてください/);
  assert.deepEqual((await board()).candidates.map((i) => i.path), ["画面/案.md"]);
});

test("「.」と空白の交ざった名前でも、引けたのと別のフォルダをゴミ箱へ入れない", async () => {
  const { add, candidateDir, board, chatWithTools } = setupFolders();
  await add("大事", "隠し");
  fs.mkdirSync(path.join(candidateDir, ".隠し"));
  const call = await chatWithTools();
  assert.match(await call("edit_candidate", { kind: "add", title: "候補", heading: ". .隠し" }), /「隠し\/候補\.md」/);
  assert.match(await call("edit_candidate", { kind: "trash_folder", heading: ". .隠し" }), /フォルダ「隠し」/);
  assert.equal(fs.existsSync(path.join(candidateDir, ".隠し")), true);
  assert.deepEqual((await board()).candidates, []);
});

test("「.」だけの名前は、使える形にそろえた「無題のノート」を指さずに断る。「ß」と「SS」のように macOS だけが同じとみなす名前は、ディスクの名前のフォルダに入れる", async () => {
  const { addFolder, add, board, candidateDir, chatWithTools } = setupFolders();
  await add("大事", "画面/無題のノート");
  const call = await chatWithTools();
  for (const heading of ["画面/..", "画面/.", "..", "画面/. ."]) {
    await assert.rejects(call("edit_candidate", { kind: "trash_folder", heading }), /はありません/);
    await assert.rejects(call("edit_candidate", { kind: "add", title: "候補", heading }), /はありません/);
    assert.equal((await addFolder(heading)).status, 400);
  }
  assert.deepEqual((await board()).candidates.map((i) => i.path), ["画面/無題のノート/大事.md"]);

  fs.mkdirSync(path.join(candidateDir, "straße"));
  await call("edit_candidate", { kind: "add", title: "候補", heading: "STRASSE" });
  assert.equal((await board()).candidates.find((i) => i.path === "straße/候補.md")?.added_by, "ai");
  assert.match(await call("edit_candidate", { kind: "rename_folder", heading: "STRASSE", name: "straße" }), /もともとその名前です/);
});

test("共通のチャットの承認: 引けたフォルダの名前で聞き、断るものは聞く前に断る。聞いている間に相手が変わったら、別のフォルダには何もしない", async () => {
  const { store, candidateDir, add, board, project, ...t } = setupFolders();
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  await sendAndWait(t, { projectId: common.id, text: "x" });
  const tools = watchTools(t, t.mcpTools);
  const servers = tools.lastTools();
  const call = (args: Record<string, unknown>) => tools.call("edit_candidate", { project: project.name, ...args }, servers);
  const titles: string[] = [];
  onTestFinished(t.bus.subscribe((e) => void (e.type === "approval" && titles.push(e.approval.title ?? ""))));
  await add("案", "UI");

  for (const args of [{ kind: "add", title: "候補", heading: "画面/\u3000" }, { kind: "move", path: "UI/案.md", heading: "画面/.." }, { kind: "add_folder", heading: "画面/\u3000/中" }]) await assert.rejects(call(args), /はありません/);
  await assert.rejects(call({ kind: "add_folder", heading: "画面/.." }), /フォルダの名前を入れてください/);
  assert.deepEqual(titles, []);

  await call({ kind: "add", title: "候補", heading: "ui" });
  assert.match(titles.at(-1) ?? "", /フォルダ「UI」にタスク候補「候補」を足す/);

  // 同じ名前があるものは、聞く前に断る。もともとその名前なら、聞かずに終える
  await add("別", "UI/中");
  titles.length = 0;
  for (const args of [
    { kind: "add", title: "案", heading: "ui" },
    { kind: "move", path: "UI/中/別.md", title: "案", heading: "UI" },
    { kind: "add_folder", heading: "ui/中" },
    { kind: "rename_folder", heading: "UI/中", name: "案.md" },
  ])
    await assert.rejects(call(args), /はもうあります/);
  assert.match(await call({ kind: "move", path: "UI/案.md", heading: "ui" }), /もともとその名前です/);
  assert.match(await call({ kind: "rename_folder", heading: "ui", name: "UI" }), /もともとその名前です/);
  assert.deepEqual(titles, []);

  // 文には、決まった行き先と、使える形にそろえた名前を出す
  await call({ kind: "move", path: "UI/中/別.md", title: "a/b", heading: null });
  assert.match(titles.at(-1) ?? "", /タスク候補「UI\/中\/別\.md」を「a-b\.md」に動かす/);
  await call({ kind: "rename_folder", heading: "ui/中", name: "c/d" });
  assert.match(titles.at(-1) ?? "", /フォルダ「UI\/中」の名前を「c-d」に変える/);
  await call({ kind: "trash_folder", heading: "UI/c-d" });

  // 全角の空白のフォルダが、聞いている間に消える（そろえた名前の別のフォルダが残る）
  const spaced = "画面\u3000案";
  for (const run of [{ kind: "trash_folder", heading: spaced }, { kind: "rename_folder", heading: spaced, name: "x" }, { kind: "add", title: "候補", heading: spaced }]) {
    fs.mkdirSync(path.join(candidateDir, spaced), { recursive: true });
    fs.mkdirSync(path.join(candidateDir, "画面 案"), { recursive: true });
    tools.answer(() => (fs.rmdirSync(path.join(candidateDir, spaced)), { action: "allow" }));
    await assert.rejects(call(run), /承認を待つ間に、タスク候補のフォルダ「画面\u3000案」が変わりました/);
    assert.deepEqual(fs.readdirSync(path.join(candidateDir, "画面 案")), []);
  }
  assert.deepEqual((await board()).candidate_headings, ["UI", "画面 案"]);
});

test("隠しフォルダと外は指さない（頭の「.」は外してそろえる）", async () => {
  const { add, renameFolder, candidateDir } = setupFolders();
  fs.mkdirSync(path.join(candidateDir, ".隠し"), { recursive: true });
  assert.equal((await add("候補", ".隠し")).path, "隠し/候補.md");
  assert.deepEqual(fs.readdirSync(path.join(candidateDir, ".隠し")), []);
  fs.mkdirSync(path.join(candidateDir, "..", "外"));
  assert.equal((await renameFolder("../外", "x")).status, 404);
});

test("numbered で作ると、同じ名前があれば番号を付ける（濁点を分けた名前とも比べる・一度にいくつ頼んでも別の番号）。ない親の中には作らずに断る", async () => {
  const { addFolder, candidateDir } = setupFolders();
  const make = async (heading: string) => (await addFolder(heading, true)).body;
  fs.mkdirSync(path.join(candidateDir, "ダミー".normalize("NFD")), { recursive: true });
  assert.deepEqual(await make("ダミー"), { heading: "ダミー-2" });
  assert.deepEqual(await make("設計"), { heading: "設計" });
  // 重なったときの作り直し（candidateNumbering.ts）の回数より多く頼み、読んでから作るまでを 1 つずつ行う（s.serial）ことも見る
  const all = await Promise.all(Array.from({ length: 12 }, () => make("設計/名称未設定フォルダ")));
  assert.deepEqual(new Set(all.map((b) => (b as { heading: string }).heading)), new Set(["設計/名称未設定フォルダ", ...Array.from({ length: 11 }, (_, i) => `設計/名称未設定フォルダ-${i + 2}`)]));
  assert.equal((await addFolder("前の名前/名称未設定フォルダ", true)).status, 404);
  assert.equal(fs.existsSync(path.join(candidateDir, "前の名前")), false);
});
