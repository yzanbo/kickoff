import assert from "node:assert/strict";
import { test } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { TurnContributor } from "@/features/chat/core/index";
import { makeProject } from "@shared/projects/testing";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { noteSection, noteTurnParts } from "./turnParts";

test("ノート: どのチャットでも「ノート」がツールパネルの「ノート」のノート（フォルダ）のことだと伝え、ノートのチャットはどのノートの横かを伝える", () => {
  const plain = noteSection({ dir: "/tmp/notes/a", file: null, commonDir: null }).lines.join("\n");
  assert.ok(plain.includes("利用者が「ノート」と言ったら、Kickoff のツールパネルの「ノート」のノートのことです"));
  assert.ok(plain.includes("ノートフォルダ `/tmp/notes/a`"));
  assert.ok(!plain.includes("の横で話しています"));
  const noteChat = noteSection({ dir: "/tmp/notes/a", file: "/tmp/notes/a/x.md", commonDir: null });
  assert.equal(noteChat.heading, "## ノート");
  assert.ok(noteChat.lines.join("\n").includes("`/tmp/notes/a/x.md` の横で話しています"));
  assert.ok(!noteChat.lines.join("\n").includes("利用者が「ノート」と言ったら"));
});

test("ノート: ノートのチャットはファイルの種類ごとの読み方を添える（Office は zip の中の XML を取り出す・動画は中身を読めない）。画像・PDF などは直す前に確かめる", () => {
  const linesOf = (file: string) => noteSection({ dir: "/tmp/notes/a", file: `/tmp/notes/a/${file}`, commonDir: null }).lines.join("\n");
  const guides: [string, string][] = [
    ["x.md", "ノートは Markdown のファイルです"],
    ["x.html", "ノートは HTML のファイルです"],
    ["x.txt", "このファイルは文字のファイルです"],
    ["x.tsv", "このファイルは CSV の表です"],
    ["x.png", "このファイルは画像です"],
    ["x.pdf", "このファイルは PDF です"],
    ["x.docx", "このファイルは Word の文書です"],
    ["x.pptx", "このファイルは PowerPoint のスライドです"],
    ["x.m4a", "このファイルは音声です"],
    ["x.key", "Pages・Numbers・Keynote か古い形式の文書です"],
  ];
  for (const [file, guide] of guides) assert.ok(linesOf(file).includes(guide), file);
  assert.ok(linesOf("x.xlsx").includes("unzip -p"));
  assert.ok(linesOf("x.webm").includes("ffprobe"));
  assert.ok(linesOf("x.numbers").includes("textutil"));
  // 文字のまま書くものはノートと同じく一緒に作る。ほかは質問に答え、直す前に確かめて写しを作る
  assert.ok(linesOf("x.csv").includes("このノートの中身を一緒に作ってください"));
  assert.ok(!linesOf("x.csv").includes("先に写しを作ってください"));
  assert.ok(linesOf("x.pdf").includes("直す前に利用者に確かめ、壊さないよう先に写しを作ってください"));
  assert.ok(!linesOf("x.pdf").includes("一緒に作ってください"));
});

test("ノート: 隠しファイルは作らないよう、既定では一覧に出ず出しても見るだけだと伝える（プロジェクトのチャット・共通のチャット）", () => {
  const said = "「.」で始まる名前（隠しファイル）は作らないでください（既定ではノートの一覧に出ず、出しても見るだけで操作できません）";
  assert.ok(noteSection({ dir: "/tmp/notes/a", file: null, commonDir: null }).lines.join("\n").includes(said));
  assert.ok(noteSection({ dir: "/tmp/notes/_common", file: null, commonDir: null, inCommon: true }).lines.join("\n").includes(said));
});

test("ノート: 共通のノートのフォルダはノートフォルダと分けて伝え、共通のノート自身のチャットではノートフォルダがそれだと伝える", () => {
  const plain = noteSection({ dir: "/tmp/notes/a", file: null, commonDir: "/tmp/notes/_common" }).lines.join("\n");
  assert.ok(plain.includes("「共通のノート」と言ったら"));
  assert.ok(plain.includes("`/tmp/notes/_common`"));
  const noteChat = noteSection({ dir: "/tmp/notes/a", file: "/tmp/notes/a/x.md", commonDir: "/tmp/notes/_common" }).lines.join("\n");
  assert.ok(noteChat.includes("`/tmp/notes/_common`"));
  const inCommon = noteSection({ dir: "/tmp/notes/_common", file: "/tmp/notes/_common/x.md", commonDir: null, inCommon: true }).lines.join("\n");
  assert.ok(inCommon.includes("このノートは「共通のノート」"));
  assert.ok(!inCommon.includes("「共通のノート」と言ったら"));
  assert.ok(!noteSection({ dir: "/tmp/notes/a", file: null, commonDir: null }).lines.join("\n").includes("共通のノート"));
});

test("ノート: 共通のチャットには、ノートは頼まれたときだけ読み書きし、始めに読みにいかないよう伝える（共通のノートのチャットはノートの横の説明のまま）", () => {
  const plain = noteSection({ dir: "/tmp/notes/_common", file: null, commonDir: null, inCommon: true }).lines.join("\n");
  assert.ok(plain.includes("共通のノートのフォルダ `/tmp/notes/_common`"));
  assert.ok(plain.includes("頼まれたときだけ読み書きしてください"));
  assert.ok(plain.includes("会話の始めにノートの一覧や中身を読みにいかないでください"));
  assert.ok(plain.includes("get_project_note_dir"));
  assert.ok(!plain.includes("このノートは「共通のノート」"));
  const noteChat = noteSection({ dir: "/tmp/notes/_common", file: "/tmp/notes/_common/x.md", commonDir: null, inCommon: true }).lines.join("\n");
  assert.ok(noteChat.includes("このノートは「共通のノート」"));
  assert.ok(!noteChat.includes("get_project_note_dir"));
});

test("ノート: 共通のチャットはアーカイブしていない利用者のプロジェクトのノートのフォルダ（あるものだけ）を読むだけで足し、書く場所は共通のノートだけ。プロジェクトのチャットには足さない", async () => {
  const root = tempDir();
  const common = makeProject(1, { kind: "common" });
  const projects = [common, makeProject(2), makeProject(3, { archived_at: "2026-01-01T00:00:00.000Z" }), makeProject(4)];
  const dirOf = (p: { id: number }) => path.join(root, p.id === 1 ? "_common" : `n${p.id}`);
  for (const id of [2, 3]) fs.mkdirSync(dirOf({ id }), { recursive: true });
  const parts = noteTurnParts({ dirOf, peekDirsOf: (list) => list.map(dirOf), projects: () => projects, commonProject: () => common, hiddenDirs: () => [], fixedPathsIn: (dir) => [path.join(dir, "_箱")], names: () => ({ fixed: [], others: [] }), publish: () => {} });
  const contextOf = (project: (typeof projects)[number]) => ({ chat: { note_path: null, project_id: project.id }, project, perTurn: <T,>(_key: string, init: () => T) => init() }) as unknown as Parameters<TurnContributor["contribute"]>[0];
  const inCommon = (await parts.contribute(contextOf(common)))!;
  assert.deepEqual(inCommon.writableDirs, [dirOf(common)]);
  assert.deepEqual(inCommon.readOnlyDirs, [dirOf({ id: 2 })]);
  assert.deepEqual(inCommon.readableDirs, [dirOf(common), dirOf({ id: 2 })]);
  // まだないフォルダは作らない
  assert.equal(fs.existsSync(dirOf({ id: 4 })), false);
  const inProject = (await parts.contribute(contextOf(projects[1])))!;
  assert.deepEqual(inProject.readOnlyDirs, []);
  // 守るフォルダは、そのチャットのプロジェクトと共通のノートの分だけを kickoff-trash に渡す
  assert.deepEqual(inProject.env, { KICKOFF_TRASH_KEEP: [path.join(dirOf({ id: 2 }), "_箱"), path.join(dirOf(common), "_箱")].join("\n") });
  assert.deepEqual(inCommon.env, { KICKOFF_TRASH_KEEP: path.join(dirOf(common), "_箱") });
  assert.deepEqual(inProject.readableDirs, [dirOf({ id: 2 }), dirOf(common)]);
});

test("ノート: AI に見せないノートの場所は、プロジェクトのチャット・共通のチャット・ノートのチャットのどれでも読ませない場所に出し、読める・書ける場所とプロンプトに入れない", async () => {
  const root = tempDir();
  const hidden = path.join(root, "_ai-hidden");
  const common = makeProject(1, { kind: "common" });
  const projects = [common, makeProject(2)];
  // 共通のノートのフォルダが _ai-hidden を中に持つ（重なって使えない）ときも、読ませない場所は出す
  const dirOf = (p: { id: number }) => (p.id === 1 ? root : path.join(root, `n${p.id}`));
  fs.mkdirSync(dirOf({ id: 2 }), { recursive: true });
  const parts = noteTurnParts({ dirOf, peekDirsOf: (list) => list.map(dirOf), projects: () => projects, commonProject: () => common, hiddenDirs: () => [hidden], fixedPathsIn: () => [], names: () => ({ fixed: [], others: [] }), publish: () => {} });
  const contextOf = (project: (typeof projects)[number], notePath: string | null) =>
    ({ chat: { note_path: notePath, project_id: project.id }, project, perTurn: <T,>(_key: string, init: () => T) => init() }) as unknown as Parameters<TurnContributor["contribute"]>[0];
  for (const [project, notePath] of [[projects[1], null], [common, null], [projects[1], "a.md"]] as const) {
    const got = (await parts.contribute(contextOf(project, notePath)))!;
    assert.deepEqual(got.hiddenDirs, [hidden]);
    const shown = [...(got.readableDirs ?? []), ...(got.writableDirs ?? []), ...(got.readOnlyDirs ?? [])];
    assert.ok(!shown.some((dir) => dir.startsWith(hidden)));
    assert.ok(!(got.promptSections ?? []).some((section) => section.lines.join("\n").includes("_ai-hidden")));
  }
  // フォルダを作らない
  assert.equal(fs.existsSync(hidden), false);
});

test("ノート: 画面で読み替えて見せる名前は、どのチャットにも本当の名前との対応を伝える（動かせないものはそう書く）。読み替える名前がなければ何も足さない", () => {
  const names = { fixed: [{ label: "_箱", path: "_box" }], others: [{ label: "_中", path: "_box/番号/_inner" }] };
  const sections = [
    { dir: "/tmp/notes/a", file: null, commonDir: null },
    { dir: "/tmp/notes/a", file: "/tmp/notes/a/x.md", commonDir: null },
    { dir: "/tmp/notes/_common", file: null, commonDir: null, inCommon: true },
  ];
  for (const note of sections) {
    // まだ新しい名前になっていない間は、対応の表を伝えず、新しい名前のフォルダを作らせない
    const pending = noteSection({ ...note, names: { ...names, pending: true } }).lines.filter((l) => l.includes("_box"));
    assert.equal(pending.length, 1);
    assert.match(pending[0], /いまある名前のまま.*（`_box`）を作ったりしないでください/);
    const lines = noteSection({ ...note, names }).lines;
    const line = lines.find((l) => l.includes("本当の名前"));
    assert.match(line ?? "", /「_箱」= `_box`（この 1 つのフォルダそのものは、名前の変更・移動・削除ができません.*）・「_中」= `_box\/番号\/_inner`$/);
    assert.equal(noteSection(note).lines.length, lines.length - 1);
  }
});
