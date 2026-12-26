import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { isAbsent, setAbsent } from "./marks";
import { createWorld, write, type World } from "./testing";

const IN_TRASH = "11111111-2222-4333-8444-555555555555";
const IN_INBOX = "11111111-2222-4333-8444-666666666666";
const HIDDEN_IN_TRASH = "11111111-2222-4333-8444-777777777777";

const backupJson = (target: string) => `${JSON.stringify({ kind: "kickoff-task", number: 1, refs: [{ kind: "note", target, memo: null }, { kind: "url", target: "https://example.com/設計.md", memo: null }] }, null, 2)}\n`;

/** 前の名前のタスク・候補・録音・AI に見せない録音・ゴミ箱と、それを指す行を一通り */
const fullWorld = (): World =>
  createWorld(({ dataDir, notes, hidden }, store, projectId) => {
    write(path.join(notes, "タスク/0001_a/a.md"));
    write(path.join(notes, "タスク/0001_a/設計.md"));
    write(path.join(notes, "タスク/0001_a/.kickoff-task.json"), backupJson("タスク/0001_a/設計.md"));
    write(path.join(notes, "タスク/0002_b/設計/設計.md"));
    write(path.join(notes, "タスク/0002_b/設計/図.png"));
    write(path.join(notes, "タスク/0002_b/仕様レビュー/仕様レビュー 1 回目.md"));
    write(path.join(notes, "タスク/タスク候補/x.md"));
    write(path.join(notes, "録音/1/1.md"));
    write(path.join(notes, "メモ.md"), "タスク/0001_a/設計.md");
    write(path.join(notes, "メモ 2.md"), "録音/1/1.md");
    write(path.join(hidden, "録音/2/2.md"));
    write(path.join(dataDir, "trash", IN_TRASH, "item/0003_c/設計.md"));
    write(path.join(dataDir, "trash", IN_TRASH, "item/0003_c/.kickoff-task.json"), backupJson("タスク/0003_c/設計.md"));
    write(path.join(dataDir, "trash", IN_TRASH, "with/0/会話"));
    write(path.join(dataDir, "trash", IN_INBOX, "item/仕様レビュー 2.md"));
    write(path.join(dataDir, "trash", IN_INBOX, "origin"), `${path.join(notes, "タスク/0001_a/仕様レビュー 2.md")}\n`);
    write(path.join(path.dirname(hidden), ".trash", HIDDEN_IN_TRASH, "item/3.md"));
    const sql = (text: string, ...values: (string | number | null)[]) => Number(store.db.prepare(text).run(...values).lastInsertRowid);
    for (const [note, text] of [["タスク/0001_a/設計.md", "a"], ["録音/1/1.md", "b"], ["タスク/0009_z/仕様レビュー.md", "c"], ["メモ.md", "d"], [null, "e"]] as const) {
      const id = sql("INSERT INTO chats (project_id, title, provider, permission_mode, status, note_path) VALUES (?, ?, 'claude', 'default', 'idle', ?)", projectId, text, note);
      if (text !== "e") continue;
      const later = [{ id: "q", text: "頼む", options: {}, attachments: [{ id: "1", kind: "note", name: "設計", note: "タスク/0002_b/設計/設計.md" }], created_at: "2026-01-01T00:00:00.000Z" }];
      sql("INSERT INTO chat_outbox (chat_id, later) VALUES (?, ?)", id, JSON.stringify(later));
    }
    const task = sql("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_a', 'spec_writing')", projectId);
    sql("INSERT INTO task_refs (task_id, kind, target, position) VALUES (?, 'note', 'タスク/0002_b/設計/図.png', 1)", task);
    sql("INSERT INTO task_refs (task_id, kind, target, position) VALUES (?, 'file', 'src/タスク/x.ts', 2)", task);
    sql("INSERT INTO db_connections (project_id, name, engine, environment, ai_access, read_only, note_path, file_path, position) VALUES (?, 'c', 'sqlite', 'dev', 'none', 0, 'タスク/0001_a/a.md', ?, 0)", projectId, path.join(notes, "タスク/0001_a/x.db"));
    const recording = "INSERT INTO meeting_recordings (project_id, place, note_path, state, method, language, model, source) VALUES (?, ?, ?, 'done', 'macos', 'ja', 'm', '{}')";
    sql(recording, projectId, "notes", "録音/1/1.md");
    sql(recording, projectId, "notes", "録音/消した/消した.md");
    sql(recording, projectId, "hidden", "録音/2/2.md");
    sql("INSERT INTO note_image_scopes (project_id, path) VALUES (?, 'タスク/0001_a/設計.md')", projectId);
    sql("INSERT INTO note_image_scopes (project_id, path) VALUES (?, '_tasks/0001_a/_design/design.md')", projectId);
    sql("UPDATE projects SET reference_paths = ? WHERE id = ?", JSON.stringify([{ path: path.join(notes, "タスク/0002_b"), kind: "folder" }]), projectId);
    const trash = "INSERT INTO trash_items (id, project_id, kind, label, origin, is_dir, details, trashed_at) VALUES (?, ?, ?, 'x', ?, ?, ?, '2026-01-01T00:00:00.000Z')";
    sql(trash, IN_TRASH, projectId, "file", path.join(notes, "タスク/0003_c"), 1, JSON.stringify({ note: "タスク/0003_c", companions: ["/tmp/会話"] }));
    sql(trash, HIDDEN_IN_TRASH, projectId, "ai_hidden_note", path.join(hidden, "録音/3/3.md"), 0, JSON.stringify({ note: "録音/3/3.md" }));
  });

const paths = (w: World) => Object.keys(w.files()).sort();

/** 途中で落とす・失敗させる引っ越し（n 回目の区切りで投げる） */
function breaking(n: number, crashed: boolean) {
  let count = 0;
  const hooks = {
    crashed: false,
    point(name: string) {
      // 文の書き換えの失敗は、フォルダを戻さない（別のテストで見る）
      if (!crashed && name.startsWith("text")) return;
      count += 1;
      if (count !== n || (!crashed && name === "undo")) return;
      hooks.crashed = crashed;
      throw new Error(`止める: ${n}`);
    },
  };
  return { hooks, count: () => count };
}

test("フォルダ・ファイル・ゴミ箱・控え・DB のパスが、全部新しい名前になる。もう一度流しても変わらない", async () => {
  const w = fullWorld();
  const before = w.files();
  const { units } = await w.run();
  assert.deepEqual(units, [{ key: w.notes, project_ids: [1], name: "p", state: "done", reason: null, missing: [], conflicts: [], moved: true }]);
  const hidden = path.relative(path.dirname(w.dataDir), w.hidden);
  assert.deepEqual(
    paths(w),
    [
      "notes/p/_tasks/0001_a/_spec/a.md",
      "notes/p/_tasks/0001_a/_design/design.md",
      "notes/p/_tasks/0001_a/.kickoff-task.json",
      "notes/p/_tasks/0002_b/_design/design.md",
      "notes/p/_tasks/0002_b/_design/図.png",
      "notes/p/_tasks/0002_b/_spec-reviews/spec-review-1.md",
      "notes/p/_tasks/_candidates/x.md",
      "notes/p/_recordings/1/1.md",
      "notes/p/メモ.md",
      "notes/p/メモ 2.md",
      `${hidden}/_recordings/2/2.md`,
      `${path.dirname(hidden)}/.trash/${HIDDEN_IN_TRASH}/item/3.md`,
      `data/trash/${IN_TRASH}/item/0003_c/_design/design.md`,
      `data/trash/${IN_TRASH}/item/0003_c/.kickoff-task.json`,
      `data/trash/${IN_TRASH}/with/0/会話`,
      `data/trash/${IN_INBOX}/item/spec-review-2.md`,
      `data/trash/${IN_INBOX}/origin`,
      "repo/",
    ].sort(),
  );
  const after = w.files();
  // 控えの中の参考資料だけが変わり、更新時刻は元のまま
  const time = (text: string) => text.slice(text.lastIndexOf("@"));
  assert.equal(after["notes/p/_tasks/0001_a/.kickoff-task.json"], backupJson("_tasks/0001_a/_design/design.md") + time(before["notes/p/タスク/0001_a/.kickoff-task.json"]));
  assert.ok(after[`data/trash/${IN_TRASH}/item/0003_c/.kickoff-task.json`].startsWith(backupJson("_tasks/0003_c/_design/design.md")));
  assert.ok(after[`data/trash/${IN_INBOX}/origin`].startsWith(`${path.join(w.notes, "_tasks/0001_a/_spec-reviews/spec-review-2.md")}\n`));
  const rows = w.rows();
  assert.deepEqual(rows.chats.map((r) => (r as { note_path: string }).note_path), ["_tasks/0001_a/_design/design.md", "_recordings/1/1.md", "_tasks/0009_z/_spec-reviews/spec-review-1.md", "メモ.md", null]);
  assert.equal(JSON.parse((rows.outbox[0] as { later: string }).later)[0].attachments[0].note, "_tasks/0002_b/_design/design.md");
  assert.deepEqual(rows.refs.map((r) => (r as { target: string }).target), ["_tasks/0002_b/_design/図.png", "src/タスク/x.ts"]);
  assert.deepEqual(rows.connections, [{ id: 1, note_path: "_tasks/0001_a/_spec/a.md", file_path: path.join(w.notes, "_tasks/0001_a/x.db") }]);
  assert.deepEqual(rows.recordings, [
    { id: 1, note_path: "_recordings/1/1.md", trashed: 0 },
    { id: 2, note_path: "_recordings/消した/消した.md", trashed: 1 },
    { id: 3, note_path: "_recordings/2/2.md", trashed: 0 },
  ]);
  assert.deepEqual(rows.images, [{ id: 2, path: "_tasks/0001_a/_design/design.md" }]);
  assert.deepEqual(JSON.parse((rows.projects[0] as { reference_paths: string }).reference_paths), [{ path: path.join(w.notes, "_tasks/0002_b"), kind: "folder" }]);
  assert.deepEqual(rows.trash, [
    { id: IN_TRASH, origin: path.join(w.notes, "_tasks/0003_c"), details: JSON.stringify({ note: "_tasks/0003_c", companions: ["/tmp/会話"] }) },
    { id: HIDDEN_IN_TRASH, origin: path.join(w.hidden, "_recordings/3/3.md"), details: JSON.stringify({ note: "_recordings/3/3.md" }) },
  ]);
  assert.deepEqual((await w.run()).units.map((u) => [u.state, u.moved]), [["done", false]]);
  assert.deepEqual([w.files(), w.rows()], [after, rows]);
});

test("どこで強制終了しても、次の起動で続きから進み、止めなかったときと同じ形になる", async () => {
  const w = fullWorld();
  const counter = breaking(0, true);
  await w.run({ hooks: counter.hooks });
  const done = [w.files(), w.rows()];
  assert.ok(counter.count() > 20);
  for (let n = 1; n <= counter.count(); n++) {
    w.reset();
    await assert.rejects(w.run({ hooks: breaking(n, true).hooks }), /止める/);
    const { units } = await w.run();
    assert.deepEqual([units[0].state, units[0].reason], ["done", null], `${n} 回目の区切り`);
    assert.deepEqual([w.files(), w.rows()], done, `${n} 回目の区切り`);
  }
}, 60_000);

test("途中で失敗したら、フォルダも中身も更新時刻も DB も元に戻し、次の起動でやり直せる。戻している途中で落ちても、次の起動で戻しきる", async () => {
  const w = fullWorld();
  const before = [w.files(), w.rows()];
  const counter = breaking(0, false);
  await w.run({ hooks: counter.hooks });
  const done = [w.files(), w.rows()];
  // 1 回目は記録を書いた直後（まだ何も動かしていない）、最後の 2 つは印を付けたあと（もう済んでいる）
  for (let n = 2; n <= counter.count() - 2; n++) {
    w.reset();
    const { units } = await w.run({ hooks: breaking(n, false).hooks });
    assert.deepEqual([units[0].state, units[0].reason], ["pending", `止める: ${n}`]);
    assert.deepEqual([w.files(), w.rows()], before, `${n} 回目の区切り`);
    assert.equal((await w.run()).units[0].state, "done");
    assert.deepEqual([w.files(), w.rows()], done, `${n} 回目の区切り`);
  }
  // 失敗して戻し始めたところで、強制終了する
  for (const stop of [1, 4, 9]) {
    w.reset();
    let failed = false;
    let undone = 0;
    const hooks = {
      crashed: false,
      point(name: string) {
        if (name === "rows" && !failed) {
          failed = true;
          throw new Error("失敗");
        }
        if (name === "undo" && ++undone === stop) {
          hooks.crashed = true;
          throw new Error("落ちた");
        }
      },
    };
    await assert.rejects(w.run({ hooks }), /落ちた/);
    assert.equal((await w.run()).units[0].state, "done");
    assert.deepEqual([w.files(), w.rows()], done);
  }
}, 60_000);

test("続けて 2 回途中で止まったら、飛ばして起動し、その次にまた試す", async () => {
  const w = fullWorld();
  for (let i = 0; i < 2; i++) await assert.rejects(w.run({ hooks: breaking(3, true).hooks }), /止める/);
  assert.deepEqual((await w.run()).units.map((u) => [u.state, u.reason]), [["pending", "続けて途中で止まったので、今回は飛ばしました"]]);
  assert.equal((await w.run()).units[0].state, "done");
});

test("前の控えの DB に戻したら DB だけを直し、古いフォルダも戻してあれば中を移す", async () => {
  const w = fullWorld();
  const db = path.join(w.dataDir, "kickoff.db");
  const old = fs.readFileSync(db);
  await w.run();
  const done = [w.files(), w.rows()];
  const back = () => {
    for (const suffix of ["-wal", "-shm"]) fs.rmSync(db + suffix, { force: true });
    fs.writeFileSync(db, old);
  };
  back();
  assert.equal((await w.run()).units[0].state, "done");
  assert.deepEqual([w.files(), w.rows()], done);
  back();
  write(path.join(w.notes, "タスク/0007_g/設計.md"));
  assert.equal((await w.run()).units[0].state, "done");
  assert.equal(fs.existsSync(path.join(w.notes, "タスク")), false);
  assert.equal(fs.readFileSync(path.join(w.notes, "_tasks/0007_g/_design/design.md"), "utf8"), "設計.md");
  assert.deepEqual(w.rows(), done[1]);
});

test("開発版では、既定の親フォルダと保存先の外のノートに触らない", async () => {
  const w = fullWorld();
  const before = w.files();
  const elsewhere = path.join(path.dirname(w.dataDir), "dev-notes");
  // 設定の親フォルダは製品版と同じ場所のまま、開発版の既定だけが違う
  w.withStores((store) => store.settings.update({ notes_dir: w.notesDir }));
  const { units } = await w.run({ scope: "devOnly", defaultDir: elsewhere });
  assert.equal(units[0].state, "outside");
  assert.deepEqual(w.files(), before);
  assert.equal((await w.run({ scope: "devOnly" })).units[0].state, "done");
});

test("開発版でも、外のノートに前の名前のものがなければ止めない。DB のパスだけを直し、ファイルも文も変えない", async () => {
  const w = createWorld(({ notes, dataDir }, store, projectId) => {
    write(path.join(notes, "_tasks/0001_a/_design/design.md"));
    write(path.join(notes, "メモ.md"), "タスク/0001_a/設計.md");
    // 中で動かすものがあるプロジェクト（文の書き換えが全体に流れる）
    write(path.join(dataDir, "own/タスク/0001_b/設計.md"));
    write(path.join(dataDir, "own/メモ.md"), "タスク/0001_b/設計.md");
    store.settings.update({ notes_dir: path.dirname(notes) });
    const own = store.projects.create({ name: "own", repo_path: dataDir, provider: "claude" });
    store.projects.update(own.id, { note_dir: path.join(dataDir, "own") });
    store.db.prepare("INSERT INTO chats (project_id, title, provider, permission_mode, status, note_path) VALUES (?, 'c', 'claude', 'default', 'idle', 'タスク/0001_a/設計.md')").run(projectId);
  });
  const outside = () => Object.entries(w.files()).filter(([file]) => file.startsWith("notes/"));
  const before = outside();
  const dev = { scope: "devOnly", defaultDir: path.join(path.dirname(w.dataDir), "dev-notes") } as const;
  assert.deepEqual((await w.run(dev)).units.map((u) => u.state), ["done", "done"]);
  assert.deepEqual(outside(), before);
  assert.equal(fs.readFileSync(path.join(w.dataDir, "own/メモ.md"), "utf8"), "_tasks/0001_b/_design/design.md");
  assert.equal(w.rows().chats.map((r) => (r as { note_path: string }).note_path)[0], "_tasks/0001_a/_design/design.md");
  // 置き場の中にだけ前の名前のファイルが残っていても、触らずに止める
  const half = createWorld(({ notes }, store) => {
    write(path.join(notes, "_tasks/0001_a/設計.md"));
    store.settings.update({ notes_dir: path.dirname(notes) });
  });
  const kept = half.files();
  assert.equal((await half.run(dev)).units[0].state, "outside");
  assert.deepEqual(half.files(), kept);
});

test("タスクの記録があるのにフォルダが見つからなければ「まだ」。記録もなければ、動かすものなしで済み", async () => {
  const w = fullWorld();
  const [tasks, recordings] = [path.join(w.notes, "タスク"), path.join(w.notes, "録音")];
  fs.renameSync(tasks, `${tasks} の写し`);
  const { units } = await w.run();
  assert.deepEqual([units[0].state, units[0].reason, units[0].missing], ["pending", "「タスク」のフォルダが見つかりません", ["タスク"]]);
  assert.equal(fs.existsSync(recordings), true);
  // 利用者が「ないまま済ませる」と決めたら、残りを移して済みにする（決めた印は残さない。消えた知らせも出さない）
  w.withStores((store) => setAbsent(store.db, 1, w.notes));
  assert.deepEqual((await w.run()).units.map((u) => [u.state, u.missing]), [["done", []]]);
  assert.equal(fs.existsSync(path.join(w.notes, "_recordings/1/1.md")), true);
  w.withStores((store) => {
    assert.equal(isAbsent(store.db, 1, w.notes), false);
    assert.deepEqual(store.db.prepare("SELECT area, path, dismissed FROM note_missing_folders").all().map((r) => ({ ...r })), [{ area: "notes", path: "_tasks", dismissed: 1 }]);
  });
  const empty = createWorld(() => {});
  assert.deepEqual((await empty.run()).units.map((u) => [u.state, u.moved]), [["done", false]]);
  assert.equal(fs.existsSync(path.join(empty.dataDir, "folder-move")), false);
});

test("動かすフォルダの中を本体にしているプロジェクトがあれば、動かさずに理由を出す", async () => {
  const w = fullWorld();
  w.withStores((store) => store.projects.create({ name: "中", repo_path: path.join(w.notes, "タスク/0001_a"), provider: "claude" }));
  const before = w.files();
  const { units } = await w.run();
  assert.deepEqual(units.map((u) => [u.state, u.reason]), [["pending", "プロジェクト「中」のフォルダが、動かすフォルダの中にあります"]]);
  assert.deepEqual(w.files(), before);
});

test("記録を読めなければ、何も動かさずに理由を返す（起動は止めない）", async () => {
  const w = fullWorld();
  const before = [w.files(), w.rows()];
  fs.mkdirSync(path.join(w.dataDir, "folder-move/record.json"), { recursive: true });
  const { units, record, failed } = await w.run();
  assert.deepEqual([units, record], [[], null]);
  assert.match(failed ?? "", /EISDIR/);
  assert.deepEqual([w.files(), w.rows()], before);
});
