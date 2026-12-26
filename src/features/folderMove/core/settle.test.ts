// 済みの印を付ける・付けない所の端の形（文の直しが残っている間・空のフォルダ・AI に見せないノートの置き場だけ・見られない場所）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { areTextsWaiting, readFinished, setAbsent, settleAt, settledRoots } from "./marks";
import { addProject, changeDir, createWorld, dirsOf, keepDb, markOf, NOW, oldPlace, recordingRow, simpleWorld, stateOf, stopAt, taskRow, write, type World } from "./testing";

const OLD = "タスク/0001_a/設計.md";
const LATER = `前は ${OLD} だった`;

const compactOf = (w: World, projectId = 1) => w.withStores((store) => store.projects.get(projectId)?.pre_compact_prompt);
const setCompact = (w: World, text: string, projectId = 1) => w.withStores((store) => store.projects.update(projectId, { pre_compact_prompt: text }));
const rename = (dir: string) => {
  fs.renameSync(dir, `${dir} の写し`);
  return () => fs.renameSync(`${dir} の写し`, dir);
};
/** 決まった名前のフォルダの外に、前のパスを書いたノートを置く */
function memoIn(dir: string): { read(): string; write(text: string): void } {
  const file = path.join(dir, "メモ.md");
  write(file, OLD);
  return { read: () => fs.readFileSync(file, "utf8"), write: (text) => write(file, text) };
}

test("DB を引っ越す前の控えに戻したら、DB の文だけを直し、あとから書いたノートの文は変えない", async () => {
  const w = simpleWorld();
  const memo = memoIn(w.notes);
  setCompact(w, OLD);
  w.withStores((store) => store.settings.update({ post_compact_prompt: path.join(w.notes, OLD) }));
  const restore = keepDb(w);
  await w.run();
  assert.deepEqual([memo.read(), compactOf(w)], [NOW, NOW]);
  memo.write(LATER);
  restore();
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.deepEqual([memo.read(), compactOf(w), w.withStores((store) => store.settings.get().post_compact_prompt)], [LATER, NOW, path.join(w.notes, NOW)]);
  assert.equal(Boolean(markOf(w)?.texts[w.notes]), true);
});

test("変えたフォルダを引っ越す前の控えに DB を戻したときも、DB の文を直す", async () => {
  const w = simpleWorld();
  await w.run();
  changeDir(w, oldPlace(w, "別"));
  setCompact(w, OLD);
  const restore = keepDb(w);
  await w.run();
  assert.equal(compactOf(w), NOW);
  restore();
  await w.run();
  assert.equal(compactOf(w), NOW);
});

test("文の直しが残っている間は、置き場が増えても・プロジェクトを足しても、文まで済んだことにしない", async () => {
  for (const add of ["hidden", "project"]) {
    const w = simpleWorld();
    const memo = memoIn(w.notes);
    setCompact(w, OLD);
    assert.deepEqual(await stateOf(w, stopAt("text")), ["done"]);
    assert.deepEqual([memo.read(), compactOf(w)], [OLD, OLD]);
    // 動いている間に付ける印（holds）と同じ条件
    const now = "2026-01-01T00:00:00.000Z";
    const settle = (id: number, roots: string[]) => w.withStores(({ db }) => settleAt(db, id, { key: w.notes, roots, now, empty: false, textsDone: !areTextsWaiting(db, w.notes, true), moved: false }));
    if (add === "hidden") settle(1, [w.notes, w.hidden]);
    else settle(addProject(w, "q", w.notes), [w.notes]);
    assert.deepEqual(await stateOf(w), ["done"]);
    assert.deepEqual([memo.read(), compactOf(w)], [NOW, NOW], add);
  }
});

test("プロジェクトを足しただけなら、済んだあとに書いた文を変えない。足したほうの文は直す", async () => {
  const w = simpleWorld();
  const memo = memoIn(w.notes);
  await w.run();
  memo.write(LATER);
  setCompact(w, LATER);
  w.withStores((store) => store.settings.update({ post_compact_prompt: path.join(w.notes, OLD) }));
  const q = addProject(w, "q", w.notes);
  setCompact(w, OLD, q);
  await w.run();
  assert.deepEqual([memo.read(), compactOf(w), compactOf(w, q)], [LATER, LATER, NOW]);
  assert.equal(w.withStores((store) => store.settings.get().post_compact_prompt), path.join(w.notes, OLD));
});

test("ノートのフォルダが見えない間は、文を済みにせず、つないだあとの起動で直す", async () => {
  const w = simpleWorld();
  const memo = memoIn(w.notes);
  await w.run({ hooks: stopAt("text") });
  const back = rename(w.notes);
  await w.run();
  assert.equal(markOf(w)?.texts[w.notes], undefined);
  back();
  await w.run();
  assert.equal(memo.read(), NOW);
});

test("ぶつかったものが残るフォルダで、印を付ける直前に止まっても、知らせと一覧を出し、文も直す", async () => {
  for (const changed of [false, true]) {
    const w = simpleWorld();
    let dir = w.notes;
    if (changed) {
      await w.run();
      w.withStores((store) => store.db.prepare("DELETE FROM meta WHERE key = 'folder_move_finished'").run());
      dir = oldPlace(w, "別");
      changeDir(w, dir);
    }
    write(path.join(dir, "タスク/メモ.md"), "前");
    write(path.join(dir, "_tasks/メモ.md"), "いま");
    const memo = memoIn(dir);
    await assert.rejects(w.run({ hooks: stopAt("rows", { crashed: true }) }), /止める/);
    assert.deepEqual(await stateOf(w), ["done"]);
    const conflicts = w.withStores((store) => readFinished(store.db))?.conflicts ?? [];
    assert.deepEqual([conflicts.length, /タスク\/メモ\.md/.test(conflicts[0]), memo.read()], [1, true, NOW]);
    // 済んだあとは、残ったものを動かそうとしない
    const files = w.files();
    await w.run();
    assert.deepEqual(w.files(), files);
  }
});

test("記録のないプロジェクトが空のまま済ませたフォルダでも、あとから写し入れた前のノートを動かす", async () => {
  // together = 2 つのプロジェクトを同じ空のフォルダに変える。違えば、空のまま済ませたほうは、先にほかへ移っている
  for (const together of [true, false]) {
    const w = simpleWorld();
    const own = path.join(w.notesDir, "q");
    write(path.join(own, "_tasks/x.md"));
    const q = addProject(w, "q", own);
    await w.run();
    const shared = path.join(w.notesDir, "空");
    fs.mkdirSync(shared);
    if (together) changeDir(w, shared);
    changeDir(w, shared, q);
    await w.run();
    assert.deepEqual([dirsOf(w, q)?.includes(shared), dirsOf(w)?.includes(shared)], [true, false]);
    if (!together) changeDir(w, own, q);
    await w.run();
    oldPlace(w, "空");
    changeDir(w, shared);
    await w.run();
    assert.equal(fs.existsSync(path.join(shared, NOW)), true);
    assert.equal(dirsOf(w)?.includes(shared), true);
    // 動かしたあとは、だれにとっても済んだ置き場になる
    write(path.join(shared, "タスク/買い物.md"));
    addProject(w, "r", shared);
    await w.run();
    assert.equal(fs.existsSync(path.join(shared, "タスク/買い物.md")), true);
  }
});

test("記録のないプロジェクトを空のフォルダに足しても、記録のあるほうは済みと覚えない", async () => {
  const w = simpleWorld();
  await w.run();
  const shared = path.join(w.notesDir, "空");
  fs.mkdirSync(shared);
  changeDir(w, shared);
  const q = addProject(w, "q", shared);
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.deepEqual([dirsOf(w)?.includes(shared), dirsOf(w, q)], [false, [shared]]);
});

test("AI に見せない録音しかなく、ノートのフォルダがまだなくても、止めずに動かす。そのあとに自分で作った「録音」は動かさない", async () => {
  const w = createWorld(({ notes, hidden }, store, projectId) => {
    fs.rmdirSync(notes);
    write(path.join(hidden, "録音/2/2.md"));
    recordingRow(store, projectId, "hidden", "録音/2/2.md");
  });
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.equal(fs.existsSync(path.join(w.hidden, "_recordings/2/2.md")), true);
  assert.deepEqual([w.rows().recordings, dirsOf(w)], [[{ id: 1, note_path: "_recordings/2/2.md", trashed: 0 }], [w.hidden]]);
  write(path.join(w.hidden, "録音/自分.md"));
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.equal(fs.existsSync(path.join(w.hidden, "録音/自分.md")), true);
  // ノートのフォルダに前のタスクが入れば、そこは引っ越す
  write(path.join(w.notes, OLD));
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.deepEqual([fs.existsSync(path.join(w.notes, NOW)), dirsOf(w)?.length], [true, 2]);
});

test("見つからないノートのフォルダに変えても、済んでいない AI に見せないノートの「録音」は動かす", async () => {
  const w = simpleWorld();
  const own = path.join(w.notesDir, "q");
  write(path.join(own, "_tasks/x.md"));
  const q = addProject(w, "q", own);
  await w.run();
  const hidden = path.join(path.dirname(w.hidden), "q");
  w.withStores((store) => store.projects.update(q, { note_folder: "q" }));
  write(path.join(hidden, "録音/2/2.md"));
  changeDir(w, path.join(w.notesDir, "ない"), q);
  assert.deepEqual(await stateOf(w), ["done", "done"]);
  assert.deepEqual([fs.existsSync(path.join(hidden, "_recordings/2/2.md")), dirsOf(w, q)?.includes(hidden)], [true, true]);
});

test("未定のプロジェクトの、使う予定の場所を見られなくても、ほかは引っ越す", async () => {
  for (const kind of ["file", "locked"]) {
    const w = createWorld(({ notes, notesDir }, store, projectId) => {
      write(path.join(notes, OLD));
      taskRow(store, projectId);
      if (kind === "file") write(path.join(notesDir, "q"));
      else fs.mkdirSync(path.join(notesDir, "q"));
      store.projects.create({ name: "q", repo_path: notesDir, provider: "claude" });
    });
    if (kind === "locked") {
      fs.chmodSync(path.join(w.notesDir, "q"), 0o000);
      onTestFinished(() => fs.chmodSync(path.join(w.notesDir, "q"), 0o700));
    }
    const run = await w.run();
    assert.deepEqual([run.failed, run.units.map((u) => u.state), fs.existsSync(path.join(w.notes, NOW))], [null, ["done"], true], kind);
  }
});

test("同じフォルダを、濁点や大文字・小文字の書き方だけ違うパスで選び直しても、済んだ置き場とみなす", async () => {
  const w = simpleWorld();
  const dir = oldPlace(w, "ガイド Notes");
  changeDir(w, dir);
  await w.run();
  write(path.join(dir, "タスク/買い物.md"));
  for (const name of ["ガイド Notes".normalize("NFD"), "ガイド notes"]) {
    const other = path.join(w.notesDir, name);
    // 書き方を区別するディスクでは、別のフォルダになる
    if (!fs.existsSync(other)) continue;
    changeDir(w, other);
    assert.deepEqual(await stateOf(w), ["done"]);
    assert.equal(fs.existsSync(path.join(dir, "タスク/買い物.md")), true, name);
  }
});

test("済んだあとで変えたフォルダを動かしても、前のフォルダに置いたままの録音を、消したものとみなさない", async () => {
  const w = createWorld(({ notes }, store, projectId) => {
    write(path.join(notes, "録音/1/1.md"));
    recordingRow(store, projectId, "notes", "録音/1/1.md");
  });
  await w.run();
  const other = path.join(w.notesDir, "別");
  write(path.join(other, "録音/9/9.md"));
  changeDir(w, other);
  await w.run();
  assert.equal(fs.existsSync(path.join(other, "_recordings/9/9.md")), true);
  assert.deepEqual(w.rows().recordings, [{ id: 1, note_path: "_recordings/1/1.md", trashed: 0 }]);
});

test("前の「録音」が見つからない間に、新しい名前の空のフォルダができていても、済みにしない", async () => {
  const w = createWorld(({ notes }, store, projectId) => {
    write(path.join(notes, "録音/1/1.md"));
    recordingRow(store, projectId, "notes", "録音/1/1.md");
  });
  const back = rename(path.join(w.notes, "録音"));
  fs.mkdirSync(path.join(w.notes, "_recordings"));
  const { units } = await w.run();
  assert.deepEqual([units[0].state, units[0].missing], ["pending", ["録音"]]);
  back();
  assert.deepEqual(await stateOf(w), ["done"]);
  assert.equal(fs.existsSync(path.join(w.notes, "_recordings/1/1.md")), true);
});

test("中身のある形で済ませた置き場は、あとで空になっても、済んだ置き場のまま", () => {
  const w = simpleWorld();
  const settled = (empty: boolean, roots: string[]) =>
    w.withStores(({ db }) => {
      settleAt(db, 1, { key: w.notes, roots, now: "2026-01-01T00:00:00.000Z", empty, textsDone: true, moved: false });
      return settledRoots(db).has(w.notes);
    });
  assert.deepEqual([settled(true, [w.notes]), settled(false, [w.notes]), settled(true, [w.notes, w.hidden])], [false, true, true]);
});

test("済んだあとに変えたフォルダを動かしている途中で見えなくなっても、ないまま済ませると決めたら済む", async () => {
  const w = simpleWorld();
  await w.run();
  const dir = oldPlace(w, "外付け");
  changeDir(w, dir);
  await assert.rejects(w.run({ hooks: stopAt("step", { crashed: true }) }), /止める/);
  rename(dir);
  assert.deepEqual(await stateOf(w), ["pending"]);
  w.withStores((store) => setAbsent(store.db, 1, dir));
  assert.deepEqual([await stateOf(w), dirsOf(w)?.includes(dir)], [["done"], true]);
});
