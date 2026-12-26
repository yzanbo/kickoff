// 引っ越しの「済んだか」を、置き場（ノートのフォルダと AI に見せないノートのフォルダ）ごとに決める所（途中で外れたディスク・控えに戻した DB・同じフォルダを使うプロジェクト・あとから変えたフォルダ）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE } from "@/foundation/core/db/db";
import { isAbsent, readMark, setAbsent } from "./marks";
import { changeDir, chatRow, createWorld, dirsOf, NOW, notePaths, simpleWorld, stopAt, write, type World, type WorldStores } from "./testing";

const stateOf = async (w: World, hooks?: ReturnType<typeof stopAt>) => (await w.run(hooks ? { hooks } : {})).units.map((u) => u.state);
const markOf = (w: World, projectId = 1) => w.withStores((store) => readMark(store.db, projectId));

/** 前の名前のタスクが入った別のフォルダ */
function oldPlace(w: World, name: string): string {
  const dir = path.join(w.notesDir, name);
  write(path.join(dir, "タスク/0001_a/設計.md"), name);
  write(path.join(dir, "タスク/0001_a/メモ.md"), "[設計](設計.md)");
  return dir;
}

/** ノートのフォルダ dir を使うプロジェクトを足す */
const addProject = (w: World, name: string, dir: string, fill: (store: WorldStores, id: number) => void = () => {}) =>
  w.withStores((store) => {
    const { id } = store.projects.create({ name, repo_path: path.join(w.dataDir, "..", `repo-${name}`), provider: "claude" });
    store.projects.update(id, { note_dir: dir });
    fill(store, id);
    return id;
  });

test("動かしている間にフォルダが見えなくなったら、記録を変えずに「まだ」にし、つないだあとの起動で最後まで動かす", async () => {
  // changed = 済んだあとに変えたフォルダの引っ越し
  for (const [crashed, changed] of [[false, false], [false, true], [true, false], [true, true]]) {
    const w = simpleWorld();
    let dir = w.notes;
    if (changed) {
      await w.run();
      dir = oldPlace(w, "外付け");
      changeDir(w, dir);
    }
    let steps = 0;
    const hooks = {
      crashed: false,
      point(name: string) {
        if (name !== "step" || ++steps !== 2) return;
        fs.renameSync(dir, `${dir} の写し`);
        hooks.crashed = crashed;
        throw new Error("外れた");
      },
    };
    if (crashed) await assert.rejects(w.run({ hooks }), /外れた/);
    else assert.deepEqual(await stateOf(w, hooks), ["pending"]);
    const { units } = await w.run();
    assert.deepEqual([units[0].state, units[0].missing], ["pending", ["タスク"]]);
    assert.match(units[0].reason ?? "", /ノートのフォルダが見つかりません/);
    fs.renameSync(`${dir} の写し`, dir);
    assert.deepEqual(await stateOf(w), ["done"]);
    assert.deepEqual([fs.existsSync(path.join(dir, NOW)), fs.existsSync(path.join(dir, "タスク"))], [true, false]);
    if (changed) assert.equal(fs.readFileSync(path.join(dir, "_tasks/0001_a/メモ.md"), "utf8"), "[設計](_design/design.md)");
    assert.deepEqual(notePaths(w), [NOW]);
  }
});

test("途中で見えなくなったフォルダも、ないまま済ませると決めたら済む", async () => {
  const w = simpleWorld();
  await assert.rejects(w.run({ hooks: stopAt("step", { crashed: true }) }), /止める/);
  fs.renameSync(w.notes, `${w.notes} の写し`);
  assert.deepEqual(await stateOf(w), ["pending"]);
  w.withStores((store) => setAbsent(store.db, 1, w.notes));
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.deepEqual([dirsOf(w)?.includes(w.notes), notePaths(w)], [true, [NOW]]);
});

test("変えたフォルダを引っ越す前の控えに DB を戻したら、前の名前で始まる行だけを直す", async () => {
  const w = simpleWorld();
  await w.run();
  const other = oldPlace(w, "別");
  w.withStores((store) => {
    store.projects.update(1, { note_dir: other });
    chatRow(store, 1, "タスク/0001_a/設計.md");
  });
  const db = path.join(w.dataDir, DB_FILE);
  const old = fs.readFileSync(db);
  await w.run();
  const files = w.files();
  for (const suffix of ["-wal", "-shm"]) fs.rmSync(db + suffix, { force: true });
  fs.writeFileSync(db, old);
  // 前のフォルダで済んだあとに書いた、前の決まりの名前に見えるパス
  w.withStores((store) => chatRow(store, 1, "_tasks/0001_a/設計.md"));
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.deepEqual(notePaths(w), [NOW, NOW, "_tasks/0001_a/設計.md"]);
  assert.deepEqual([w.files(), dirsOf(w)?.includes(other)], [files, true]);
});

test("済んだフォルダに利用者が作った「タスク」は、同じフォルダを使うプロジェクトを足しても動かさない。足したほうの行だけを直す", async () => {
  const w = simpleWorld();
  await w.run();
  const folders = markOf(w)?.folders;
  write(path.join(w.notes, "タスク/買い物.md"));
  w.withStores((store) => chatRow(store, 1, "タスク/買い物.md"));
  const files = w.files();
  const q = addProject(w, "q", w.notes, (store, id) => void chatRow(store, id, "タスク/0001_a/設計.md"));
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.deepEqual([w.files(), notePaths(w)], [files, [NOW, "タスク/買い物.md", NOW]]);
  assert.deepEqual([dirsOf(w, q), markOf(w)?.folders], [[w.notes], folders]);
  // 済んでいるほかのプロジェクトが移ってきたときも同じ
  const own = path.join(w.notesDir, "r");
  write(path.join(own, "_tasks/x.md"));
  const r = addProject(w, "r", own);
  await w.run();
  changeDir(w, w.notes, r);
  w.withStores((store) => chatRow(store, r, "タスク/買い物.md"));
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.equal(fs.existsSync(path.join(w.notes, "タスク/買い物.md")), true);
  assert.equal(notePaths(w).at(-1), "タスク/買い物.md");
});

test("タスクが見つからずに止まっているフォルダに、同じ番号のほかのタスクができても、済みにしない", async () => {
  const w = simpleWorld();
  const old = path.join(w.notes, "タスク");
  fs.renameSync(old, `${old} の写し`);
  assert.deepEqual(await stateOf(w), ["pending"]);
  write(path.join(w.notes, "_tasks/0001_ほか/_spec/ほか.md"));
  assert.deepEqual(await stateOf(w), ["pending"]);
  fs.renameSync(`${old} の写し`, old);
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.equal(fs.existsSync(path.join(w.notes, NOW)), true);
});

test("済んだプロジェクトのタスクがなくても、同じフォルダを使うほかのプロジェクトを止めない", async () => {
  const w = simpleWorld();
  await w.run();
  const other = path.join(w.notesDir, "別");
  write(path.join(other, "録音/1/1.md"));
  changeDir(w, other);
  addProject(w, "q", other);
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.equal(fs.existsSync(path.join(other, "_recordings/1/1.md")), true);
});

test("AI に見せないノートの置き場も、済んだかを覚える", async () => {
  const w = simpleWorld();
  await w.run();
  assert.deepEqual(dirsOf(w), [w.notes, w.hidden]);
  // 済んだ置き場に自分で作った「録音」は、ふつうのノートのフォルダを変えても動かない
  write(path.join(w.hidden, "録音/自分.md"));
  const other = oldPlace(w, "別");
  changeDir(w, other);
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.deepEqual([fs.existsSync(path.join(w.hidden, "録音/自分.md")), fs.existsSync(path.join(other, NOW))], [true, true]);
  // あとから決まる置き場に前の「録音」があれば、そこに決めて動かす
  const own = path.join(w.notesDir, "q");
  write(path.join(own, "_tasks/x.md"));
  const q = addProject(w, "q", own);
  await w.run();
  assert.deepEqual(dirsOf(w, q), [own]);
  const hidden = path.join(path.dirname(w.hidden), "q");
  write(path.join(hidden, "録音/2/2.md"));
  assert.deepEqual(await stateOf(w), ["done", "done"]);
  assert.deepEqual([fs.existsSync(path.join(hidden, "_recordings/2/2.md")), dirsOf(w, q)], [true, [own, hidden]]);
});

test("同じフォルダを使うほかのプロジェクトの、AI に見せないノートだけを動かしても、済んでいるほうの日時は変えない", async () => {
  const w = simpleWorld();
  await w.run();
  const folders = markOf(w)?.folders;
  const q = addProject(w, "q", w.notes);
  write(path.join(path.dirname(w.hidden), "q/録音/2/2.md"));
  assert.deepEqual((await w.run()).units.map((u) => [u.state, u.moved]), [["done", true]]);
  assert.deepEqual([dirsOf(w, q)?.length, markOf(w)?.folders], [2, folders]);
});

test("ないまま済ませると決めたのは、そのときのフォルダだけ", async () => {
  const w = simpleWorld();
  fs.renameSync(w.notes, `${w.notes} の写し`);
  await w.run();
  w.withStores((store) => setAbsent(store.db, 1, w.notes));
  const other = path.join(w.notesDir, "外れている");
  changeDir(w, other);
  assert.deepEqual(await stateOf(w), ["pending"]);
  assert.equal(w.withStores((store) => isAbsent(store.db, 1, other)), false);
});

test("ノートのフォルダが未定でも、使う予定の場所に前の名前のフォルダがあれば、そこに決めて動かす", async () => {
  const w = createWorld(({ notes, notesDir }, store) => {
    write(path.join(notes, "メモ.md"));
    write(path.join(notesDir, "q/タスク/0001_a/設計.md"));
    store.projects.create({ name: "q", repo_path: notesDir, provider: "claude" });
    store.projects.create({ name: "未定", repo_path: notes, provider: "claude" });
  });
  await w.run();
  assert.equal(fs.existsSync(path.join(w.notesDir, "q", NOW)), true);
  const folders = w.withStores((store) => Object.fromEntries(store.projects.list().map((p) => [p.name, p.note_folder])));
  assert.deepEqual(folders, { p: "p", q: "q", 未定: null });
});

test("読めない印は、ないものとして扱う。ほかのプロジェクトは止めない", async () => {
  for (const broken of ["{", "null", '{"folders":"x","dirs":"y","texts":{}}', '{"folders":"x","dirs":[],"texts":null}']) {
    const w = simpleWorld();
    const own = path.join(w.notesDir, "q");
    write(path.join(own, "メモ.md"));
    const q = addProject(w, "q", own, (store, id) => void store.db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)").run(`folder_move:${id}`, broken));
    assert.deepEqual(await stateOf(w), ["done", "done"], broken);
    assert.deepEqual([fs.existsSync(path.join(w.notes, NOW)), dirsOf(w, q)], [true, [own]]);
  }
});

test("記録があるのに空のフォルダに変えたら、覚えずに見直し、あとから写し入れた前のノートを動かす", async () => {
  const w = simpleWorld();
  await w.run();
  const other = path.join(w.notesDir, "空");
  fs.mkdirSync(other);
  changeDir(w, other);
  assert.deepEqual([await stateOf(w), dirsOf(w)?.includes(other)], [["done"], false]);
  oldPlace(w, "空");
  assert.deepEqual([await stateOf(w), dirsOf(w)?.includes(other)], [["done"], true]);
  assert.equal(fs.readFileSync(path.join(other, NOW), "utf8"), "空");
  // 記録もなければ、空でも済んだことにする
  const plain = createWorld(() => {});
  await plain.run();
  const next = path.join(plain.notesDir, "空");
  fs.mkdirSync(next);
  changeDir(plain, next);
  await plain.run();
  assert.equal(dirsOf(plain)?.includes(next), true);
});

test("ほかのフォルダを動かしたら日時を新しくし、行き来しただけ・動かすもののないフォルダに変えただけなら変えない", async () => {
  const w = simpleWorld();
  await w.run();
  const first = markOf(w);
  changeDir(w, oldPlace(w, "別"));
  await w.run();
  const second = markOf(w);
  assert.ok(first && second && second.folders > first.folders);
  assert.deepEqual([Object.keys(second.texts).length, second.texts[w.notes]], [2, first.texts[w.notes]]);
  changeDir(w, w.notes);
  await w.run();
  assert.deepEqual(markOf(w), second);
  const other = path.join(w.notesDir, "ほか");
  write(path.join(other, "_tasks/x.md"));
  changeDir(w, other);
  await w.run();
  assert.deepEqual([dirsOf(w)?.includes(other), markOf(w)?.folders], [true, second.folders]);
});
