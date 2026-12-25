// フォルダの中のファイルの操作（本物のフォルダで）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { folderFiles, hashOf, isRenamedSelf } from "./folderFiles";

const OUTSIDE = "フォルダの外のファイルです";

/** 中のフォルダ（root）と、その隣の外のフォルダ（outside） */
function setup(opts: { rejectDotNames?: boolean; maxAssetBytes?: number } = {}) {
  const base = tempDir();
  const root = path.join(base, "root");
  const outside = path.join(base, "outside");
  fs.mkdirSync(path.join(root, "sub"), { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(root, "a.md"), "a\n");
  fs.writeFileSync(path.join(outside, "secret.txt"), "secret\n");
  const files = folderFiles(root, { outsideMessage: OUTSIDE, maxAssetBytes: opts.maxAssetBytes ?? 1024, rejectDotNames: opts.rejectDotNames });
  return { root, outside, files };
}

test("外を断る: 字面の外・root そのもの・絶対パス・外を指すリンクの先", async () => {
  const { root, outside, files } = setup();
  for (const rel of ["../outside/secret.txt", "", ".", "/etc/hosts", "sub/../../x"]) await assert.rejects(files.inside(rel), new RegExp(OUTSIDE));
  assert.equal(await files.inside("sub/x.md"), path.join(fs.realpathSync(root), "sub/x.md"));
  fs.symlinkSync(path.join(outside, "secret.txt"), path.join(root, "link.txt"));
  fs.symlinkSync(path.join(root, "a.md"), path.join(root, "inner.md"));
  await assert.rejects(files.read("link.txt"), new RegExp(OUTSIDE));
  await assert.rejects(files.asset("link.txt"), new RegExp(OUTSIDE));
  await assert.rejects(files.rawFile("link.txt"), new RegExp(OUTSIDE));
  assert.equal((await files.read("inner.md")).content, "a\n");
  await assert.rejects(files.read("none.md"), /ファイルが見つかりません: none.md/);
  assert.equal(await files.exists("link.txt"), true);
  assert.equal(await files.exists("none.md"), false);
});

test("読む・保存: 指紋が違えば Conflict（null なら確かめない）。NUL があればバイナリ", async () => {
  const { root, files } = setup();
  const first = await files.read("a.md");
  assert.deepEqual(first, { content: "a\n", hash: hashOf(Buffer.from("a\n")), binary: false, truncated: false });
  const saved = await files.write("a.md", "b\n", first.hash);
  assert.equal(saved.hash, hashOf(Buffer.from("b\n")));
  await assert.rejects(files.write("a.md", "c\n", first.hash), /ほかでファイルが変わりました/);
  await files.write("a.md", "c\n", null);
  assert.equal(fs.readFileSync(path.join(root, "a.md"), "utf8"), "c\n");
  fs.writeFileSync(path.join(root, "bin"), Buffer.from([1, 0, 2]));
  assert.deepEqual(await files.read("bin"), { content: "", hash: "", binary: true, truncated: false });
  await assert.rejects(files.read("sub"), /ファイルではありません/);
});

test("バイトの保存: そのまま書く。beforeWrite は指紋を確かめたあと・書く前に実体のパスで呼び、投げたら書かない", async () => {
  const { root, files } = setup();
  const file = path.join(root, "bin");
  fs.writeFileSync(file, Buffer.from([1, 0, 2]));
  const seen: string[] = [];
  const data = new Uint8Array([9, 0, 8]);
  const record = async (real: string) => void seen.push(real);
  // 指紋が違えば beforeWrite を呼ばない
  await assert.rejects(files.write("bin", data, "違う指紋", { beforeWrite: record }), /ほかでファイルが変わりました/);
  assert.deepEqual(seen, []);
  await assert.rejects(files.write("bin", data, null, { beforeWrite: async () => { throw new Error("控えられない"); } }), /控えられない/);
  assert.deepEqual(fs.readFileSync(file), Buffer.from([1, 0, 2]));
  const saved = await files.write("bin", data, hashOf(Buffer.from([1, 0, 2])), { beforeWrite: record });
  assert.equal(saved.hash, hashOf(data));
  assert.deepEqual(seen, [fs.realpathSync(file)]);
  assert.deepEqual(new Uint8Array(fs.readFileSync(file)), data);
});

test("作る: 途中のフォルダも作る・同じ名前は Conflict・使えない名前・途中のフォルダのリンクが外を指せば断る", async () => {
  const { root, outside, files } = setup();
  await files.create("new/deep/b.md", { dir: false, content: "b" });
  assert.equal(fs.readFileSync(path.join(root, "new/deep/b.md"), "utf8"), "b");
  await files.create("folder", { dir: true });
  assert.ok(fs.statSync(path.join(root, "folder")).isDirectory());
  await assert.rejects(files.create("a.md", { dir: false }), /「a.md」はもうあります/);
  for (const rel of ["x//y", "../x", "a\\b"]) await assert.rejects(files.create(rel, { dir: false }), /その名前は使えません/);
  fs.symlinkSync(outside, path.join(root, "out"));
  await assert.rejects(files.create("out/c.md", { dir: false }), new RegExp(OUTSIDE));
  await assert.rejects(files.create("out/d/c.md", { dir: false }), new RegExp(OUTSIDE));
  assert.equal(fs.existsSync(path.join(outside, "c.md")), false);
});

test("名前の変更: 同じフォルダの中・大文字小文字だけの変更は許す・同じ名前は Conflict", async () => {
  const { root, files } = setup();
  fs.writeFileSync(path.join(root, "sub/b.md"), "b");
  assert.equal(await files.rename("sub/b.md", "c.md"), "sub/c.md");
  assert.equal(await files.rename("sub/c.md", "C.md"), "sub/C.md");
  assert.deepEqual(fs.readdirSync(path.join(root, "sub")), ["C.md"]);
  assert.equal(await files.rename("a.md", "a.md"), "a.md");
  await assert.rejects(files.rename("a.md", "sub"), /「sub」はもうあります/);
  for (const name of ["", "..", "x/y"]) await assert.rejects(files.rename("a.md", name), /その名前は使えません/);
  await assert.rejects(files.rename("none.md", "x.md"), /ファイルが見つかりません/);
});

test("動かす: 途中のフォルダも作る・その中へは動かさない・行き先に同じ名前は Conflict（大文字小文字だけなら動かす）", async () => {
  const { root, files } = setup();
  await files.move("a.md", "x/y/a.md");
  assert.equal(fs.readFileSync(path.join(root, "x/y/a.md"), "utf8"), "a\n");
  await assert.rejects(files.move("x", "x/y/x"), /その中へは動かせません/);
  fs.writeFileSync(path.join(root, "sub/b.md"), "b");
  await assert.rejects(files.move("sub/b.md", "x/y/a.md"), /行き先に同じ名前の「a.md」があります/);
  await files.move("sub/b.md", "sub/B.md");
  assert.deepEqual(fs.readdirSync(path.join(root, "sub")), ["B.md"]);
  await assert.rejects(files.move("none.md", "z.md"), /ファイルが見つかりません: none.md/);
});

test("名前の変更・動かす: 濁点を分けた名前を、同じ見た目の合わせた名前にできる（自分自身とは重ならない）", async () => {
  const { root, files } = setup();
  const [split, joined] = ["デザイン".normalize("NFD"), "デザイン".normalize("NFC")];
  const names = () => fs.readdirSync(path.join(root, "sub"));
  fs.mkdirSync(path.join(root, "sub", split));
  await files.move(`sub/${split}`, `sub/${joined}`);
  assert.deepEqual(names(), [joined]);
  await files.rename(`sub/${joined}`, split);
  assert.deepEqual(names(), [split]);
  fs.mkdirSync(path.join(root, "sub", "別"));
  await assert.rejects(files.move("sub/別", `sub/${joined}`), /行き先に同じ名前の/);

  // 親のフォルダの書き方だけが違う所へは動かさない（ディスクの親の名前は変わらないのに、呼んだ側が新しいパスで覚えるため）
  await files.create(`sub/${split}/案.md`, { dir: false });
  await assert.rejects(files.move(`sub/${split}/案.md`, `sub/${joined}/案.md`), /行き先に同じ名前の/);
});

test("名前の変更・動かす: 書き方だけを変えたあと、確かめる一覧を読めなくても成功にする（名前はもう変わっている）", async () => {
  const { root, files } = setup();
  // 書く・開くだけができて、一覧を読めないフォルダ
  fs.chmodSync(root, 0o300);
  try {
    assert.equal(await files.rename("a.md", "A.md"), "A.md");
    await files.move("A.md", "a.md");
  } finally {
    fs.chmodSync(root, 0o700);
  }
  assert.ok(fs.readdirSync(root).includes("a.md"));
});

test("名前の変更・動かす: 名前の違うハードリンクは別のもの（同じ実体でも、重なったとする）", async () => {
  const { root, files } = setup();
  fs.linkSync(path.join(root, "a.md"), path.join(root, "b.md"));
  await assert.rejects(files.rename("a.md", "b.md"), /「b.md」はもうあります/);
  await assert.rejects(files.move("a.md", "b.md"), /行き先に同じ名前の/);
  assert.equal(await files.taken("a.md", "b.md"), true);
  assert.equal(await files.taken("a.md", "A.md"), false);
});

test("isRenamedSelf: 同じフォルダの・書き方だけが違う・同じ実体のときだけ自分自身", () => {
  const [self, other] = [{ ino: 1, dev: 1 }, { ino: 2, dev: 1 }];
  assert.equal(isRenamedSelf("/x/a.md", "/x/A.md", self, self), true);
  // 大文字・小文字を区別するディスクの別のファイル・別のディスク・元がない
  assert.equal(isRenamedSelf("/x/a.md", "/x/A.md", self, other), false);
  assert.equal(isRenamedSelf("/x/a.md", "/x/A.md", self, { ino: 1, dev: 2 }), false);
  assert.equal(isRenamedSelf("/x/a.md", "/x/A.md", null, self), false);
  assert.equal(isRenamedSelf("/x/a.md", "/x/b.md", self, self), false);
  assert.equal(isRenamedSelf("/x/a.md", "/X/a.md", self, self), false);
});

test("動かす: 行き先の途中のフォルダのリンクが外を指せば断る（外へ動かさない）", async () => {
  const { root, outside, files } = setup();
  fs.symlinkSync(outside, path.join(root, "out"));
  await assert.rejects(files.move("a.md", "out/a.md"), new RegExp(OUTSIDE));
  await assert.rejects(files.move("a.md", "out/d/a.md"), new RegExp(OUTSIDE));
  assert.deepEqual(fs.readdirSync(outside), ["secret.txt"]);
  assert.ok(fs.existsSync(path.join(root, "a.md")));
});

test("asset: 上限を超えたら断る（rawFile は上限なしで実体と大きさを返す）・ゴミ箱へは put に任せ、なければ NotFound", async () => {
  const { root, files } = setup({ maxAssetBytes: 4 });
  fs.writeFileSync(path.join(root, "big.css"), "12345");
  await assert.rejects(files.asset("big.css"), /大きすぎます/);
  assert.deepEqual(await files.rawFile("big.css"), { path: path.join(fs.realpathSync(root), "big.css"), size: 5 });
  await assert.rejects(files.rawFile("sub"), /ファイルが見つかりません/);
  assert.equal((await files.asset("a.md")).toString(), "a\n");
  await assert.rejects(files.asset("sub"), /ファイルが見つかりません/);
  assert.equal(await files.trash("a.md", async (abs) => abs), path.join(fs.realpathSync(root), "a.md"));
  await assert.rejects(files.trash("none.md", async () => null), /ファイルが見つかりません/);
});

test("「.」の名前: rejectDotNames なら作る・保存する・動かす・ゴミ箱へ・名前に使うのを断る（読むのは断らない）", async () => {
  const { root, files } = setup({ rejectDotNames: true });
  fs.writeFileSync(path.join(root, ".hidden.css"), "x");
  for (const run of [
    () => files.create(".x.md", { dir: false }),
    () => files.create("sub/.x/a.md", { dir: false }),
    () => files.write(".hidden.css", "y", null),
    () => files.move("a.md", ".a.md"),
    () => files.move(".hidden.css", "h.css"),
    () => files.trash(".hidden.css", async () => null),
    () => files.rename("a.md", ".a.md"),
  ]) {
    await assert.rejects(run(), /「.」で始まる名前は使えません/);
  }
  assert.equal((await files.asset(".hidden.css")).toString(), "x");
  assert.equal((await files.read(".hidden.css")).content, "x");
});

test("moveTo: ほかのフォルダへ動かす（途中のフォルダを作る）。同じ名前・中へ・「.」の名前は断る", async () => {
  const { root, outside, files } = setup({ rejectDotNames: true });
  const dest = folderFiles(outside, { outsideMessage: OUTSIDE, maxAssetBytes: 1024, rejectDotNames: true });
  await files.moveTo("a.md", dest, "新/a.md");
  assert.equal(fs.readFileSync(path.join(outside, "新", "a.md"), "utf8"), "a\n");
  assert.ok(!fs.existsSync(path.join(root, "a.md")));
  // 行き先に同じ名前があれば上書きしない
  fs.writeFileSync(path.join(root, "secret.txt"), "mine\n");
  await assert.rejects(files.moveTo("secret.txt", dest, "secret.txt"), /同じ名前/);
  assert.equal(fs.readFileSync(path.join(outside, "secret.txt"), "utf8"), "secret\n");
  await assert.rejects(files.moveTo("secret.txt", dest, ".隠し.txt"), /「\.」で始まる/);
  await assert.rejects(files.moveTo("ない.md", dest, "x.md"), /見つかりません/);
  // 行き先のフォルダが動かすフォルダの中（重なったフォルダ）なら断る
  const inner = folderFiles(path.join(root, "sub"), { outsideMessage: OUTSIDE, maxAssetBytes: 1024 });
  const parent = folderFiles(path.dirname(root), { outsideMessage: OUTSIDE, maxAssetBytes: 1024 });
  await assert.rejects(parent.moveTo("root", inner, "y"), /その中へは/);
});
