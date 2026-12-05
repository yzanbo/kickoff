// ファイルの控えと戻し（本物の git を一時フォルダで動かす）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { testStore } from "@/app/core/testing/testStore";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { SNAPSHOT_MAX_FILE_BYTES } from "@shared/chat/fileRestore";
import { createFileSnapshotStore } from "@/features/chat/core/db/fileSnapshots";
import { FileSnapshots } from "./fileSnapshots";
import { SnapshotRepo, snapshotDirOf } from "./snapshotRepo";

/** 控えと、偽のゴミ箱（入れたファイルは別の一時フォルダへ動かす）と、作業を 1 回分進める関数 */
function setup(workdir: string) {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: workdir, provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "A", status: "completed", model: null });
  const root = tempDir();
  const bin = tempDir();
  const trashed: string[] = [];
  const copies: string[] = [];
  const warnings: string[] = [];
  const trash = {
    putPath: async (target: string) => (trashed.push(target), fs.renameSync(target, path.join(bin, String(trashed.length)))),
    putCopy: async (source: string) => void copies.push(fs.readFileSync(source, "utf8")),
  };
  const snapshots = new FileSnapshots({ root, store: createFileSnapshotStore(store.db), log: { warn: (m) => void warnings.push(m) }, trash });
  /** 自分の発言を送り、始めの控え → AI の変更 → 終わりの控え（told は作業の途中に伝えた発言を足す） */
  const turn = async (change: () => void, opts: { dir?: string; told?: () => void } = {}) => {
    const uuid = `u${store.events.latestId(chat.id) ?? 0}`;
    const user = store.events.add(chat.id, { type: "user", text: "依頼", message_uuid: uuid });
    const dir = opts.dir ?? workdir;
    snapshots.begin({ chatId: chat.id, workdir: dir, promptId: uuid, position: store.events.latestId(chat.id) ?? 0 });
    await snapshots.idle();
    change();
    opts.told?.();
    store.events.add(chat.id, { type: "notice", message: "終わり" });
    snapshots.end({ chatId: chat.id, workdir: dir, position: store.events.latestId(chat.id) ?? 0 });
    await snapshots.idle();
    return { id: user.id, message_uuid: uuid };
  };
  return { store, chat, project, root, snapshots, turn, trashed, copies, warnings };
}

const write = (dir: string, name: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
};
const read = (dir: string, name: string) => fs.readFileSync(path.join(dir, name), "utf8");
const names = (files: { name: string; change: string }[]) => files.map((f) => `${f.change}:${f.name}`);

test("Git の作業場所: 作業のあいだに変えた・作った・消したファイルを戻す。無視するファイル・大きいファイルは控えず、利用者のリポジトリは変えない", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a0\n", "b.txt": "b0\n", ".gitignore": "ignored.txt\n" } });
  write(path.join(dir, ".git"), "info/exclude", "local-only.txt\n");
  write(dir, "ignored.txt", "i0");
  write(dir, "local-only.txt", "l0");
  const userRepo = () => ({ objects: git("count-objects", "-v"), refs: git("for-each-ref"), staged: git("diff", "--cached", "--name-only"), exclude: read(dir, ".git/info/exclude") });
  const before = userRepo();
  const { snapshots, turn, trashed, project, chat } = setup(dir);
  const u1 = await turn(() => {
    write(dir, "a.txt", "a1\n");
    fs.unlinkSync(path.join(dir, "b.txt"));
    write(dir, "made/deep/n.txt", "new");
    write(dir, "ignored.txt", "i1");
    write(dir, "local-only.txt", "l1");
    fs.writeFileSync(path.join(dir, "big.bin"), Buffer.alloc(SNAPSHOT_MAX_FILE_BYTES + 1));
  });
  // 作業のあとに利用者が別のファイルを直した（戻す一覧に出さない）
  write(dir, "c.txt", "user");

  const plan = await snapshots.preview(chat.id, u1, dir);
  assert.deepEqual(names(plan.files), ["modified:a.txt", "deleted:b.txt", "added:made/deep/n.txt"]);
  assert.deepEqual(plan.changed_elsewhere, []);
  assert.deepEqual(plan.skipped, [path.join(dir, "big.bin")]);
  // 戻すと a.txt は 1 行入れ替わり、b.txt の 1 行が戻り、n.txt の 1 行が消える
  assert.deepEqual([plan.insertions, plan.deletions], [2, 2]);
  // 利用者のリポジトリ（.git の中も）は何も変わらない
  assert.deepEqual(userRepo(), before);

  const done = await snapshots.restore(chat.id, u1, dir, { include: [], projectId: project.id });
  assert.deepEqual(names(done.files), names(plan.files));
  assert.equal(read(dir, "a.txt"), "a0\n");
  assert.equal(read(dir, "b.txt"), "b0\n");
  assert.deepEqual(trashed, [path.join(dir, "made/deep/n.txt")]);
  // AI がファイルと一緒に作ったフォルダは残さない
  assert.equal(fs.existsSync(path.join(dir, "made")), false);
  assert.equal(read(dir, "ignored.txt"), "i1");
  assert.equal(read(dir, "local-only.txt"), "l1");
  assert.equal(read(dir, "c.txt"), "user");
  assert.ok(fs.existsSync(path.join(dir, "big.bin")));
  assert.deepEqual((await snapshots.preview(chat.id, u1, dir)).files, []);
});

test("ほかから変わったファイル: 作業のあとで変わったものは選んだときだけ戻し（書き直す前の中身はゴミ箱へ写す）、作業の合間に変わった分は消さない", async () => {
  const { dir } = gitRepo({ files: { "x.txt": "x0", "y.txt": "y0" } });
  const { snapshots, turn, copies, project, chat } = setup(dir);
  const u1 = await turn(() => write(dir, "x.txt", "x1"));
  // 作業の合間に利用者が y を直す
  write(dir, "y.txt", "y-user");
  const u2 = await turn(() => (write(dir, "x.txt", "x2"), write(dir, "y.txt", "y2")));
  // 作業のあとに利用者が x を直す
  write(dir, "x.txt", "x-user");

  const second = await snapshots.preview(chat.id, u2, dir);
  assert.deepEqual(names(second.files), ["modified:y.txt"]);
  assert.deepEqual(names(second.changed_elsewhere), ["modified:x.txt"]);
  // 選ばなければ x はそのまま、y は 2 回目の作業の前（利用者が直した中身）へ
  await snapshots.restore(chat.id, u2, dir, { include: [], projectId: project.id });
  assert.equal(read(dir, "x.txt"), "x-user");
  assert.equal(read(dir, "y.txt"), "y-user");

  // 1 回目の前へ: x を選ぶと最初の中身へ戻し、利用者の中身はゴミ箱に写す
  const first = await snapshots.preview(chat.id, u1, dir);
  assert.deepEqual(names(first.changed_elsewhere), ["modified:x.txt"]);
  const done = await snapshots.restore(chat.id, u1, dir, { include: [path.join(dir, "x.txt")], projectId: project.id });
  assert.deepEqual(names(done.files), ["modified:x.txt"]);
  assert.deepEqual(done.changed_elsewhere, []);
  assert.equal(read(dir, "x.txt"), "x0");
  assert.equal(read(dir, "y.txt"), "y-user");
  assert.deepEqual(copies, ["x-user"]);
});

test("作業の途中に伝えた発言はその作業の始めから戻す。控えのない発言は断る", async () => {
  const { dir } = gitRepo({ files: { "a.txt": "a0" } });
  const { snapshots, turn, store, chat } = setup(dir);
  let told = { id: 0, message_uuid: "told" };
  await turn(() => write(dir, "a.txt", "a1"), { told: () => (told = { id: store.events.add(chat.id, { type: "user", text: "伝える", message_uuid: "told" }).id, message_uuid: "told" }) });
  assert.deepEqual(names((await snapshots.preview(chat.id, told, dir)).files), ["modified:a.txt"]);
  const old = store.events.add(chat.id, { type: "user", text: "控えの前", message_uuid: "old" });
  await assert.rejects(snapshots.preview(chat.id, { id: old.id, message_uuid: "old" }, dir), /ファイルの控えがない/);
});

test("Git でないフォルダ: node_modules・.env・入れ子のリポジトリは控えない", async () => {
  const dir = tempDir();
  write(dir, "a.txt", "a0");
  write(dir, "node_modules/m.js", "m0");
  write(dir, ".env", "SECRET=0");
  gitRepo({ dir: path.join(dir, "nested"), files: { "n.txt": "n0" } });
  const { snapshots, turn, chat } = setup(dir);
  const u1 = await turn(() => {
    write(dir, "a.txt", "a1");
    write(dir, "node_modules/m.js", "m1");
    write(dir, ".env", "SECRET=1");
    write(dir, "nested/n.txt", "n1");
  });
  assert.deepEqual(names((await snapshots.preview(chat.id, u1, dir)).files), ["modified:a.txt"]);
});

test("作業場所を移したあとも、移す前の作業場所のファイルを戻す。もうない作業場所は一覧で知らせる", async () => {
  const a = gitRepo({ files: { "f.txt": "a0" } }).dir;
  const b = gitRepo({ files: { "f.txt": "b0" } }).dir;
  const { snapshots, turn, chat } = setup(a);
  const u1 = await turn(() => write(a, "f.txt", "a1"));
  await turn(() => write(b, "f.txt", "b1"), { dir: b });
  const plan = await snapshots.preview(chat.id, u1, b);
  assert.deepEqual(plan.files.map((f) => f.path), [path.join(a, "f.txt"), path.join(b, "f.txt")]);
  fs.renameSync(a, `${a}-gone`);
  const gone = await snapshots.preview(chat.id, u1, b);
  assert.deepEqual(gone.missing_workplaces, [a]);
  assert.deepEqual(gone.files.map((f) => f.path), [path.join(b, "f.txt")]);
});

test("片付け: 消したチャットの控えの参照を外し、もうない作業場所の置き場は消す。保存先を含む作業場所は控えない", async () => {
  const { dir } = gitRepo({ files: { "a.txt": "a0" } });
  const { snapshots, turn, store, chat, root, warnings } = setup(dir);
  await turn(() => write(dir, "a.txt", "a1"));
  const repo = new SnapshotRepo(snapshotDirOf(root, dir), dir);
  assert.equal((await repo.keptIds()).length, 2);
  store.db.prepare("DELETE FROM chats WHERE id = ?").run(chat.id);
  await snapshots.sweep();
  assert.deepEqual(await repo.keptIds(), []);
  assert.ok(fs.existsSync(repo.dir));
  fs.renameSync(dir, `${dir}-gone`);
  await snapshots.sweep();
  assert.equal(fs.existsSync(repo.dir), false);
  // 置き場を含む作業場所（ホームなど）は、控えも頼まない
  const wide = setup(path.dirname(root));
  await wide.turn(() => {});
  assert.equal(fs.readdirSync(wide.root).length, 0);
  assert.deepEqual(warnings, []);
});
