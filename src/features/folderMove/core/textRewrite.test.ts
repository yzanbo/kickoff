import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { readMark } from "./marks";
import { createWorld, write, type World } from "./testing";

const ABOUT = "0142_Kickoff が作るフォルダの名前を英語にして、置き場所を整理する";
const sha1 = (text: string) => createHash("sha1").update(text).digest("hex");

/** 文の中に前のパスを書いたノートと DB の行 */
const textWorld = (): World =>
  createWorld(({ notes, hidden }, store, projectId) => {
    write(path.join(notes, "タスク/0001_a/a.md"), "[設計](設計/設計.md) [メモ](../../メモ.md)");
    write(path.join(notes, "タスク/0001_a/設計/設計.md"), "`設計.md` に書いた");
    write(path.join(notes, `タスク/${ABOUT}/x.md`), "タスク/0001_a/設計/設計.md");
    write(path.join(notes, "録音/1/1.md"), "録音/1/1.md");
    write(path.join(notes, "メモ.md"), `[a](タスク/0001_a/a.md) と ${path.join(notes, "タスク/0001_a/設計/設計.md")}`);
    write(path.join(notes, "図.html"), `<a href="${encodeURIComponent("タスク")}/0001_a/a.md">`);
    fs.writeFileSync(path.join(notes, "別の符号.md"), Buffer.from([0x83, 0x5e, ...Buffer.from("タスク/0001_a/a.md")]));
    write(path.join(hidden, "録音/2/2.md"), "録音/2/2.md と タスク/0001_a/a.md");
    const run = (text: string, ...values: (string | number | null)[]) => Number(store.db.prepare(text).run(...values).lastInsertRowid);
    const old = "タスク/0001_a/設計/設計.md";
    for (const [number, folder, state] of [[1, "0001_a", "implementing"], [2, "0002_b", "done"], [142, ABOUT, "implementing"]] as const) {
      const task = run("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, ?, ?, ?)", projectId, number, folder, state);
      run("INSERT INTO task_review_findings (task_id, title, body, question, skip_reason, answer_text, answer_kind, answer_via, answered_at, options, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'other', 'screen', '2026-01-01T00:00:00.000Z', ?, 'ai', 'ai')", task, old, "設計.md", old, old, old, JSON.stringify([{ label: `「${old}」`, description: "" }]));
      run("INSERT INTO task_refs (task_id, kind, target, memo, position) VALUES (?, 'url', 'https://example.com', ?, 0)", task, old);
      run("INSERT INTO task_waits (task_id, target_number, reason, created_at) VALUES (?, 9, ?, '2026-01-01T00:00:00.000Z')", task, old);
      run("INSERT INTO task_start_drafts (task_id, kind, body, created_at) VALUES (?, 'design', ?, '2026-01-01T00:00:00.000Z')", task, JSON.stringify({ text: "設計/設計.md", stop: false }));
    }
    run("INSERT INTO task_prompts (project_id, kind, text) VALUES (?, 'design', ?)", projectId, "設計/設計.md と タスク/0001_a/a.md");
    run("UPDATE projects SET pre_compact_prompt = ? WHERE id = ?", old, projectId);
    store.settings.update({ post_compact_prompt: `${old} と ${path.join(notes, old)}` });
    const [one, all] = [0, 1].map((every) => run("INSERT INTO snippets (all_projects, text, position) VALUES (?, ?, ?)", every, old, every));
    run("INSERT INTO snippet_scopes (snippet_id, project_id) VALUES (?, ?)", one, projectId);
    assert.ok(all > one);
    const chat = run("INSERT INTO chats (project_id, title, provider, permission_mode, status) VALUES (?, 'c', 'claude', 'default', 'idle')", projectId);
    const item = { options: {}, attachments: [], created_at: "2026-01-01T00:00:00.000Z" };
    const mark = { project_id: projectId, task_id: 1, task_number: 1, request_number: 1, state: "implementing", records_workplace: false };
    const gate = { kind: "task_request", label: "x", payload: { ...mark, reserved: { kind: "design", undo: null, cancel: null, draft: { text: "設計/設計.md", stop: false } } } };
    run("INSERT INTO chat_outbox (chat_id, later) VALUES (?, ?)", chat, JSON.stringify([{ ...item, id: "1", text: `設計/設計.md ${old}` }, { ...item, id: "2", text: "設計/設計.md", gate }]));
    run("INSERT INTO chat_returned_drafts (project_id, chat_id, body, created_at) VALUES (?, ?, ?, '2026-01-01T00:00:00.000Z')", projectId, chat, JSON.stringify({ text: old, attachments: [{ id: "1", kind: "note", name: "設計", note: old }], new_chat: null }));
  });

const texts = (w: World) =>
  w.withStores((store) => {
    const all = (sql: string) => store.db.prepare(sql).all().map((r) => Object.values(r));
    return {
      findings: all("SELECT title, body, question, skip_reason, answer_text, options FROM task_review_findings ORDER BY id"),
      memos: all("SELECT r.memo, w.reason, d.body FROM task_refs r JOIN task_waits w USING (task_id) JOIN task_start_drafts d USING (task_id) ORDER BY r.id"),
      returned: all("SELECT body FROM chat_returned_drafts").map(([body]) => JSON.parse(String(body)) as unknown),
      prompts: all("SELECT text FROM task_prompts"),
      projects: all("SELECT pre_compact_prompt FROM projects"),
      app: store.settings.get().post_compact_prompt,
      snippets: all("SELECT text FROM snippets ORDER BY id"),
      outbox: (JSON.parse(String(all("SELECT later FROM chat_outbox")[0][0])) as { text: string; gate?: { payload: { reserved: { draft: { text: string } } } } }[]).map((m) => [m.text, m.gate?.payload.reserved.draft.text]),
      mark: readMark(store.db, 1)?.texts[w.notes] ?? null,
    };
  });

/** 次の起動で直すために覚えたノート */
const textsLeft = (w: World) => (JSON.parse(read(w.dataDir, "folder-move/record.json")) as { textsLeft?: string[] }).textsLeft ?? [];

const read = (dir: string, file: string) => fs.readFileSync(path.join(dir, file), "utf8");

test("ノートと DB の文の中の前のパスが、いまのパスになる。名前だけの文字・終えたタスク・引っ越しのことを書いたタスクは変えない", async () => {
  const w = textWorld();
  const before = w.files();
  await w.run();
  assert.equal(read(w.notes, "_tasks/0001_a/_spec/a.md"), "[設計](../_design/design.md) [メモ](../../../メモ.md)");
  assert.equal(read(w.notes, "_tasks/0001_a/_design/design.md"), "`設計.md` に書いた");
  assert.equal(read(w.notes, `_tasks/${ABOUT}/x.md`), "タスク/0001_a/設計/設計.md");
  assert.equal(read(w.notes, "_recordings/1/1.md"), "_recordings/1/1.md");
  const memo = `[a](_tasks/0001_a/_spec/a.md) と ${path.join(w.notes, "_tasks/0001_a/_design/design.md")}`;
  assert.equal(read(w.notes, "メモ.md"), memo);
  assert.equal(read(w.notes, "図.html"), '<a href="_tasks/0001_a/_spec/a.md">');
  assert.equal(read(w.hidden, "_recordings/2/2.md"), "_recordings/2/2.md と _tasks/0001_a/_spec/a.md");
  const after = w.files();
  const [timeOf, unread] = [(text: string) => text.slice(text.lastIndexOf("@")), "notes/p/別の符号.md"];
  assert.equal(timeOf(after["notes/p/メモ.md"]), timeOf(before["notes/p/メモ.md"]));
  assert.equal(after[unread], before[unread]);
  const old = "タスク/0001_a/設計/設計.md";
  const now = "_tasks/0001_a/_design/design.md";
  const finding = (at: string) => [at, "設計.md", at, at, at, JSON.stringify([{ label: `「${at}」`, description: "" }])];
  const { mark, ...rows } = texts(w);
  assert.deepEqual(rows, {
    findings: [finding(now), finding(old), finding(old)],
    memos: [[now, now, '{"text":"_design/design.md","stop":false}'], [old, old, '{"text":"設計/設計.md","stop":false}'], [old, old, '{"text":"設計/設計.md","stop":false}']],
    returned: [{ text: now, attachments: [{ id: "1", kind: "note", name: "設計", note: now }], new_chat: null }],
    prompts: [["_design/design.md と _tasks/0001_a/_spec/a.md"]],
    projects: [[now]],
    app: `${old} と ${path.join(w.notes, now)}`,
    snippets: [[now], [old]],
    outbox: [[`設計/設計.md ${now}`, undefined], ["_design/design.md", "_design/design.md"]],
  });
  assert.notEqual(mark, null);
  // 画面の書きかけが覚えている指紋を直せるように、組を残す
  const record = JSON.parse(read(w.dataDir, "folder-move/record.json")) as { noteHashes: [string, string][] };
  assert.ok(record.noteHashes.some(([from, to]) => from === sha1(before["notes/p/メモ.md"].replace(/@\d+$/, "")) && to === sha1(memo)));
  await w.run();
  assert.deepEqual([w.files(), texts(w)], [after, { ...rows, mark }]);
});

test("文の書き換えに失敗しても、フォルダは動いたままで済みになり、次の起動で続ける", async () => {
  const w = textWorld();
  const hooks = {
    crashed: false,
    point(name: string) {
      if (name === "textRows") throw new Error("失敗");
    },
  };
  assert.equal((await w.run({ hooks })).units[0].state, "done");
  assert.equal(texts(w).mark, null);
  assert.deepEqual(texts(w).snippets, [["タスク/0001_a/設計/設計.md"], ["タスク/0001_a/設計/設計.md"]]);
  await w.run();
  assert.notEqual(texts(w).mark, null);
  assert.equal(texts(w).snippets[0][0], "_tasks/0001_a/_design/design.md");
});

test("書いている間に中身が変わったノートは上書きせず、次の起動で直す。書き込めないノートは、あとに残さない", async () => {
  const w = textWorld();
  const memo = path.join(w.notes, "メモ.md");
  const hooks = { crashed: false, point: (name: string) => void (name === "text" && !fs.readFileSync(memo, "utf8").includes("追記") && fs.appendFileSync(memo, " 追記")) };
  await w.run({ hooks });
  const { mark } = texts(w);
  assert.notEqual(mark, null);
  assert.deepEqual(textsLeft(w), [memo]);
  assert.match(fs.readFileSync(memo, "utf8"), /^\[a\]\(タスク.* 追記$/);
  // 残ったものだけを直す。もう直したノートと DB に、あとから書いた文は変えない
  const later = "前は タスク/0001_a/a.md だった";
  const [other, backups] = [path.join(w.notes, "図.html"), () => fs.readdirSync(path.join(w.dataDir, "folder-move/backups"))];
  fs.writeFileSync(other, later);
  w.withStores((store) => store.settings.update({ post_compact_prompt: later }));
  assert.equal(backups().length, 1);
  await w.run();
  assert.match(fs.readFileSync(memo, "utf8"), /^\[a\]\(_tasks.* 追記$/);
  assert.deepEqual([fs.readFileSync(other, "utf8"), texts(w).app, texts(w).mark, textsLeft(w)], [later, later, mark, []]);
  // 直すものがなくなれば、控えも増やさない
  const count = backups().length;
  await w.run();
  assert.equal(backups().length, count);

  const locked = textWorld();
  const dir = path.join(locked.notes, "錠");
  write(path.join(dir, "x.md"), "タスク/0001_a/a.md");
  fs.chmodSync(dir, 0o500);
  onTestFinished(() => fs.chmodSync(dir, 0o700));
  await locked.run();
  assert.notEqual(texts(locked).mark, null);
});

test("書き込みを止めてあるノートは、中のパスも直さずに済みにする", async () => {
  const w = textWorld();
  const memo = path.join(w.notes, "読み出しのみ.md");
  write(memo, "タスク/0001_a/a.md");
  fs.chmodSync(memo, 0o444);
  await w.run();
  assert.deepEqual([fs.readFileSync(memo, "utf8"), fs.statSync(memo).mode & 0o777], ["タスク/0001_a/a.md", 0o444]);
  assert.notEqual(texts(w).mark, null);
});

test("まだ動かしていないプロジェクトを指すパスは変えず、そのプロジェクトが済んだときに直す", async () => {
  const w = textWorld();
  const other = path.join(w.notesDir, "q");
  write(path.join(other, "タスク/0001_a/a.md"), "x");
  const memo = path.join(w.notes, "ほか.md");
  write(memo, `${path.join(other, "タスク/0001_a/a.md")} と タスク/0001_a/a.md`);
  const inside = w.withStores((store) => {
    const q = store.projects.create({ name: "q", repo_path: path.join(w.dataDir, "..", "repo-q"), provider: "claude" });
    store.projects.update(q.id, { note_folder: "q" });
    return store.projects.create({ name: "中", repo_path: path.join(other, "タスク/0001_a"), provider: "claude" }).id;
  });
  assert.deepEqual((await w.run()).units.map((u) => u.state).sort(), ["done", "pending"]);
  assert.equal(fs.readFileSync(memo, "utf8"), `${path.join(other, "タスク/0001_a/a.md")} と _tasks/0001_a/_spec/a.md`);
  // 済んだあとに書いた文は、あとからほかのプロジェクトが済んでも、前の決まりで読み替えない
  const later = path.join(w.notes, "あと.md");
  write(later, "前は タスク/0001_a/a.md だった");
  w.withStores((store) => {
    store.projects.update(inside, { repo_path: w.dataDir });
    store.db.prepare("UPDATE projects SET pre_compact_prompt = '前は タスク/0001_a/a.md だった' WHERE id = 1").run();
  });
  const mark = texts(w).mark;
  await w.run();
  assert.equal(fs.readFileSync(memo, "utf8"), `${path.join(other, "_tasks/0001_a/_spec/a.md")} と _tasks/0001_a/_spec/a.md`);
  assert.equal(fs.readFileSync(later, "utf8"), "前は タスク/0001_a/a.md だった");
  assert.deepEqual([texts(w).projects[0], texts(w).mark], [["前は タスク/0001_a/a.md だった"], mark]);
});

test("読めないノートとフォルダは、それだけを飛ばす", async () => {
  const w = textWorld();
  const [file, dir] = [path.join(w.notes, "読めない.md"), path.join(w.notes, "入れない")];
  write(file, "タスク/0001_a/a.md");
  write(path.join(dir, "x.md"), "タスク/0001_a/a.md");
  fs.chmodSync(file, 0o000);
  fs.chmodSync(dir, 0o000);
  onTestFinished(() => {
    fs.chmodSync(file, 0o600);
    fs.chmodSync(dir, 0o700);
  });
  await w.run();
  assert.notEqual(texts(w).mark, null);
  assert.match(read(w.notes, "メモ.md"), /^\[a\]\(_tasks/);
});

test("名前がとても長いノートも直せる。更新時刻は、ミリ秒より細かい分まで元のまま", async () => {
  const w = textWorld();
  const long = path.join(w.notes, `${"長".repeat(83)}.md`);
  write(long, "タスク/0001_a/a.md");
  fs.utimesSync(long, 1_700_000_000, 1_700_000_000.123456);
  const { mtimeMs } = fs.statSync(long);
  await w.run();
  assert.equal(fs.readFileSync(long, "utf8"), "_tasks/0001_a/_spec/a.md");
  assert.ok(Math.abs(fs.statSync(long).mtimeMs - mtimeMs) < 0.01);
  assert.deepEqual([textsLeft(w), fs.readdirSync(w.notes).filter((name) => name.includes("kickoff-move"))], [[], []]);
});

test("文を直す前に別のフォルダへ変えたら、前のフォルダの文は、戻したときに直す", async () => {
  const w = textWorld();
  assert.equal((await w.run({ hooks: { crashed: false, point: (name) => { if (name === "textRows") throw new Error("失敗"); } } })).units[0].state, "done");
  const memo = path.join(w.notes, "あと.md");
  write(memo, "タスク/0001_a/a.md");
  const other = path.join(w.notesDir, "別");
  write(path.join(other, "_tasks/x.md"));
  const change = (dir: string) => w.withStores((store) => store.projects.update(1, { note_dir: dir }));
  change(other);
  await w.run();
  assert.equal(texts(w).mark, null);
  assert.equal(fs.readFileSync(memo, "utf8"), "タスク/0001_a/a.md");
  change(w.notes);
  await w.run();
  assert.notEqual(texts(w).mark, null);
  assert.equal(fs.readFileSync(memo, "utf8"), "_tasks/0001_a/_spec/a.md");
});
