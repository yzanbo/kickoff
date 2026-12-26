// 引っ越しの、いつもと違う形（フォルダが見つからない・記録を書けない・あとからプロジェクトを足した・リンク・権限・知らせ）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { requireSpace } from "./backup";
import { isAbsent, readFinished, readMark, setAbsent } from "./marks";
import { createWorld, write, type World, type WorldStores } from "./testing";

type Rows = Pick<WorldStores, "db">;

const chatRow = (store: Rows, projectId: number, note: string) =>
  store.db.prepare("INSERT INTO chats (project_id, title, provider, permission_mode, status, note_path) VALUES (?, 'c', 'claude', 'default', 'idle', ?)").run(projectId, note);
const taskRow = (store: Rows, projectId: number) => store.db.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_a', 'spec_writing')").run(projectId);

/** タスク 1 件と、それを指すチャット */
const simpleWorld = (): World =>
  createWorld(({ notes }, store, projectId) => {
    write(path.join(notes, "タスク/0001_a/設計.md"));
    taskRow(store, projectId);
    chatRow(store, projectId, "タスク/0001_a/設計.md");
  });

const NOW = "_tasks/0001_a/_design/design.md";
const notePaths = (w: World) => w.rows().chats.map((r) => (r as { note_path: string }).note_path);
const marked = (w: World, projectId = 1) => w.withStores((store) => readMark(store.db, projectId) !== null);

/** name の区切りで止める（crashed なら、強制終了と同じ） */
function stopAt(stop: string, { crashed = false, before = () => {} }: { crashed?: boolean; before?: () => void } = {}) {
  const hooks = {
    crashed: false,
    point(name: string) {
      if (name !== stop) return;
      before();
      hooks.crashed = crashed;
      throw new Error("止める");
    },
  };
  return hooks;
}

test("前の名前のフォルダが見つからない間に、新しい名前の空のフォルダができていても、済みにしない", async () => {
  const w = simpleWorld();
  const old = path.join(w.notes, "タスク");
  fs.renameSync(old, `${old} の写し`);
  fs.mkdirSync(path.join(w.notes, "_tasks"));
  assert.deepEqual((await w.run()).units.map((u) => [u.state, u.missing]), [["pending", ["タスク"]]]);
  assert.equal(marked(w), false);
  fs.renameSync(`${old} の写し`, old);
  assert.equal((await w.run()).units[0].state, "done");
  assert.equal(fs.existsSync(path.join(w.notes, NOW)), true);
});

test("ノートのフォルダごと見つからなければ、記録があれば「まだ」。記録もなければ、止めずに、済んだ印も付けない", async () => {
  const w = simpleWorld();
  fs.renameSync(w.notes, `${w.notes} の写し`);
  const { units } = await w.run();
  assert.equal(units[0].state, "pending");
  assert.match(units[0].reason ?? "", /^ノートのフォルダが見つかりません: /);
  fs.renameSync(`${w.notes} の写し`, w.notes);
  assert.equal((await w.run()).units[0].state, "done");

  const empty = createWorld(() => {});
  fs.rmSync(empty.notes, { recursive: true });
  assert.equal((await empty.run()).units[0].state, "done");
  assert.equal(marked(empty), false);
  // つないだら、次の起動で動かせる
  write(path.join(empty.notes, "タスク/0001_a/設計.md"));
  assert.equal((await empty.run()).units[0].moved, true);
  assert.equal(marked(empty), true);
});

test("番号の付いたタスクがなくても、完了にした候補の記録があれば、見失っていると分かる。候補の状態は変わらない", async () => {
  const w = createWorld(({ notes }, store, projectId) => {
    write(path.join(notes, "タスク/タスク候補/x.md"));
    store.db.prepare("INSERT INTO candidate_items (project_id, path, state) VALUES (?, 'x.md', 'done')").run(projectId);
  });
  const rows = () => w.withStores((store) => store.db.prepare("SELECT path, state FROM candidate_items").all().map((r) => ({ ...r })));
  const before = rows();
  fs.renameSync(w.notes, `${w.notes} の写し`);
  assert.equal((await w.run()).units[0].state, "pending");
  fs.renameSync(`${w.notes} の写し`, w.notes);
  assert.equal((await w.run()).units[0].state, "done");
  assert.equal(fs.existsSync(path.join(w.notes, "_tasks/_candidates/x.md")), true);
  assert.deepEqual(rows(), before);
});

test("ノートのフォルダごとないまま済ませると決めたら、済みにする", async () => {
  const w = simpleWorld();
  fs.rmSync(w.notes, { recursive: true });
  assert.equal((await w.run()).units[0].state, "pending");
  w.withStores((store) => setAbsent(store.db, 1, true));
  assert.equal((await w.run()).units[0].state, "done");
  assert.deepEqual([marked(w), notePaths(w)], [true, [NOW]]);
  assert.equal(w.withStores((store) => isAbsent(store.db, 1)), false);
});

test("戻している間に記録を書けなくても、フォルダは最後まで戻す。次の起動でやり直せる", async () => {
  const w = simpleWorld();
  const before = [w.files(), w.rows()];
  // 記録の書きかけの名前をフォルダでふさいで、書けなくする
  const blocked = path.join(w.dataDir, "folder-move/record.json.tmp");
  const hooks = stopAt("rows", { before: () => fs.mkdirSync(blocked) });
  assert.deepEqual((await w.run({ hooks })).units.map((u) => [u.state, u.reason]), [["pending", "止める"]]);
  assert.deepEqual([w.files(), w.rows()], before);
  fs.rmSync(blocked, { recursive: true });
  assert.equal((await w.run()).units[0].state, "done");
  assert.deepEqual(notePaths(w), [NOW]);
});

test("済んだあとの記録を書けなくても、済みのまま。前のフォルダへ戻さない", async () => {
  const w = simpleWorld();
  const hooks = { crashed: false, point: (name: string) => void (name === "marked" && fs.mkdirSync(path.join(w.dataDir, "folder-move/record.json.tmp"))) };
  assert.deepEqual((await w.run({ hooks })).units.map((u) => [u.state, u.moved]), [["done", true]]);
  assert.equal(marked(w), true);
  assert.equal(fs.existsSync(path.join(w.notes, NOW)), true);
});

/** 引っ越したあとで、前の決まりの名前に見えるパスを書き、同じノートのフォルダを使うプロジェクトを足す */
function join(w: World): number {
  return w.withStores((store) => {
    chatRow(store, 1, "_tasks/0001_a/設計.md");
    const q = store.projects.create({ name: "q", repo_path: w.dataDir, provider: "claude" });
    store.projects.update(q.id, { note_dir: w.notes });
    chatRow(store, q.id, "タスク/0001_a/設計.md");
    return q.id;
  });
}

test("同じフォルダを使うプロジェクトをあとから足しても、済んでいるプロジェクトの行と、フォルダは変えない", async () => {
  const w = simpleWorld();
  await w.run();
  const id = join(w);
  const files = w.files();
  assert.deepEqual((await w.run()).units.map((u) => [u.state, u.moved]), [["done", false]]);
  assert.deepEqual(notePaths(w), [NOW, "_tasks/0001_a/設計.md", NOW]);
  assert.deepEqual([w.files(), marked(w, id)], [files, true]);
  // 知らせは、動かしたときの 1 回だけ
  assert.deepEqual(w.withStores((store) => readFinished(store.db)?.names), ["p"]);
});

test("足したプロジェクトの行の直しに失敗しても・途中で落ちても、済んだフォルダは戻さない", async () => {
  for (const crashed of [false, true]) {
    const w = simpleWorld();
    await w.run();
    join(w);
    const files = w.files();
    const run = w.run({ hooks: stopAt("rows", { crashed }) });
    if (crashed) await assert.rejects(run, /止める/);
    else assert.equal((await run).units[0].state, "pending");
    assert.deepEqual(w.files(), files);
    assert.equal((await w.run()).units[0].state, "done");
    assert.deepEqual([w.files(), notePaths(w)], [files, [NOW, "_tasks/0001_a/設計.md", NOW]]);
  }
});

test("印を付けた直後に落ちても、済んだ知らせは残る。あとから足したプロジェクトを、動かしたときと取り違えない", async () => {
  const w = simpleWorld();
  await assert.rejects(w.run({ hooks: stopAt("marked", { crashed: true }) }), /止める/);
  assert.deepEqual(w.withStores((store) => readFinished(store.db)?.names), ["p"]);
  join(w);
  assert.deepEqual((await w.run()).units.map((u) => [u.state, u.moved]), [["done", false]]);
  assert.deepEqual(notePaths(w), [NOW, "_tasks/0001_a/設計.md", NOW]);
});

/** 済んだあとで、プロジェクトのノートのフォルダを dir に変える */
const changeDir = (w: World, dir: string) => w.withStores((store) => store.projects.update(1, { note_dir: dir }));
const dirsOf = (w: World) => w.withStores((store) => readMark(store.db, 1)?.dirs);

test("済んだあとで、前の名前のフォルダが残る別のフォルダに変えたら、次の起動で動かす。途中で落ちても・失敗しても、次の起動で終える", async () => {
  for (const [stop, crashed] of [[null, false], ["step", true], ["step", false], ["rows", true], ["rows", false], ["marked", true]] as const) {
    const w = simpleWorld();
    await w.run();
    const other = path.join(w.notesDir, "控え");
    write(path.join(other, "タスク/0001_a/設計.md"), "控えの設計");
    write(path.join(other, "メモ.md"), "タスク/0001_a/設計.md");
    changeDir(w, other);
    if (stop !== null) {
      const run = w.run({ hooks: stopAt(stop, { crashed }) });
      if (crashed) await assert.rejects(run, /止める/);
      else assert.deepEqual([(await run).units[0].state, fs.readFileSync(path.join(other, "タスク/0001_a/設計.md"), "utf8")], ["pending", "控えの設計"]);
    }
    const again = (await w.run()).units[0];
    assert.equal(again.state, "done", String(stop));
    assert.equal(fs.readFileSync(path.join(other, NOW), "utf8"), "控えの設計");
    assert.deepEqual([fs.existsSync(path.join(other, "タスク")), fs.readFileSync(path.join(other, "メモ.md"), "utf8")], [false, NOW]);
    assert.deepEqual([dirsOf(w), notePaths(w)], [[w.notes, other], [NOW]]);
    // 前のフォルダに戻しても、もう動かさない
    changeDir(w, w.notes);
    const files = w.files();
    assert.deepEqual((await w.run()).units.map((u) => [u.state, u.moved]), [["done", false]]);
    assert.deepEqual(w.files(), files);
  }
});

test("済んだフォルダに利用者が作った「タスク」は動かさない。動かすもののないフォルダに変えただけなら、そこも済みにする（見つからない間は覚えない）", async () => {
  const w = simpleWorld();
  await w.run();
  const other = path.join(w.notesDir, "別");
  changeDir(w, other);
  assert.deepEqual([(await w.run()).units[0].state, dirsOf(w)], ["done", [w.notes]]);
  fs.mkdirSync(other);
  assert.deepEqual([(await w.run()).units[0].state, dirsOf(w)], ["done", [w.notes, other]]);
  write(path.join(other, "タスク/買い物.md"));
  assert.equal((await w.run()).units[0].moved, false);
  assert.equal(fs.existsSync(path.join(other, "タスク/買い物.md")), true);
});

test("開発版では、リンクの先が外にあるフォルダも動かさない", async () => {
  const w = simpleWorld();
  const [old, outside] = [path.join(w.notes, "タスク"), path.join(w.dataDir, "../外")];
  fs.renameSync(old, outside);
  fs.symlinkSync(outside, old);
  assert.equal((await w.run({ scope: "devOnly" })).units[0].state, "outside");
  assert.equal(fs.existsSync(path.join(outside, "0001_a/設計.md")), true);
});

test("書き換えたノートの権限は、元のまま", async () => {
  const w = simpleWorld();
  const memo = path.join(w.notes, "メモ.md");
  write(memo, "タスク/0001_a/設計.md");
  fs.chmodSync(memo, 0o600);
  await w.run();
  assert.equal(fs.readFileSync(memo, "utf8"), NOW);
  assert.equal(fs.statSync(memo).mode & 0o777, 0o600);
});

test("もともと録音のフォルダがなかった置き場は、消えたと知らせない", async () => {
  const w = createWorld(({ notes, hidden }, store, projectId) => {
    write(path.join(notes, "録音/1/1.md"));
    fs.mkdirSync(hidden, { recursive: true });
    const insert = store.db.prepare("INSERT INTO meeting_recordings (project_id, place, note_path, state, method, language, model, source) VALUES (?, ?, ?, 'done', 'macos', 'ja', 'm', '{}')");
    insert.run(projectId, "notes", "録音/1/1.md");
    insert.run(projectId, "hidden", "録音/2/2.md");
  });
  assert.equal((await w.run()).units[0].state, "done");
  const rows = w.withStores((store) => store.db.prepare("SELECT area, path, dismissed FROM note_missing_folders").all().map((r) => ({ ...r })));
  assert.deepEqual(rows, [{ area: "ai_hidden", path: "_recordings", dismissed: 1 }]);
});

test("ゴミ箱に入れたプロジェクトも引っ越す", async () => {
  const w = simpleWorld();
  w.withStores((store) => store.db.prepare("UPDATE projects SET trashed_at = '2026-01-01T00:00:00.000Z' WHERE id = 1").run());
  assert.equal((await w.run()).units[0].state, "done");
  assert.deepEqual([marked(w), notePaths(w)], [true, [NOW]]);
});

test("やり直すたびに控えを取り直し、失敗のあとに書いた中身も入れる", async () => {
  const w = createWorld(({ notes }, store, projectId) => {
    write(path.join(notes, "タスク/0001_a/設計.md"));
    write(path.join(notes, "タスク/0001_a/.kickoff-task.json"), JSON.stringify({ kind: "kickoff-task", refs: [{ kind: "note", target: "タスク/0001_a/設計.md", memo: "前" }] }));
    taskRow(store, projectId);
  });
  const control = path.join(w.notes, "タスク/0001_a/.kickoff-task.json");
  assert.equal((await w.run({ hooks: stopAt("rows") })).units[0].state, "pending");
  fs.writeFileSync(control, fs.readFileSync(control, "utf8").replace('"前"', '"あと"'));
  assert.equal((await w.run()).units[0].state, "done");
  const backups = path.join(w.dataDir, "folder-move/backups");
  const memoOf = (file: string) => (JSON.parse(fs.readFileSync(file, "utf8")) as { refs: { memo: string }[] }).refs[0].memo;
  assert.deepEqual(fs.readdirSync(backups).sort().map((dir) => memoOf(path.join(backups, dir, "files/0.before"))), ["前", "あと"]);
  assert.equal(memoOf(path.join(w.notes, "_tasks/0001_a/.kickoff-task.json")), "あと");
});

test("控えを取れるだけの空きがなければ、始めない", async () => {
  await requireSpace(process.cwd(), 1);
  await assert.rejects(requireSpace(process.cwd(), Number.MAX_SAFE_INTEGER), /空き容量が足りない/);
});
