import assert from "node:assert/strict";
import { test } from "vitest";
import { movedPath } from "@shared/folderMove/pathMap";
import type { MovedArea } from "@shared/foundation/pathMoves";
import type { TreeEntry } from "./noteTree";
import { planArea, planStored } from "./plan";

/** ファイルのパスの並びから、親のフォルダも入れた一覧を作る（「/」で終われば空のフォルダ） */
function entries(...paths: string[]): TreeEntry[] {
  const out = new Map<string, boolean>();
  for (const p of paths) {
    const parts = p.replace(/\/$/, "").split("/");
    parts.forEach((_, i) => out.set(parts.slice(0, i + 1).join("/"), i < parts.length - 1 || p.endsWith("/")));
  }
  return [...out].map(([path, dir]) => ({ path, dir }));
}

/** 動かす前 → 後の表 */
const after = (area: MovedArea, ...paths: string[]) => Object.fromEntries(planArea(area, entries(...paths)).files.map((f) => [f.was, f.path]));

test("前の形・フォルダ分けの形・混ざった形のタスクが、同じ新しい形になる", () => {
  assert.deepEqual(
    after("notes", "タスク/0001_a/a.md", "タスク/0001_a/設計.md", "タスク/0001_a/仕様レビュー.md", "タスク/0001_a/仕様レビュー 2.md", "タスク/0001_a/レビュー 3.md", "タスク/0001_a/メモ.md", "タスク/0001_a/.kickoff-task.json"),
    {
      "タスク/0001_a/a.md": "_tasks/0001_a/_spec/a.md",
      "タスク/0001_a/設計.md": "_tasks/0001_a/_design/design.md",
      "タスク/0001_a/仕様レビュー.md": "_tasks/0001_a/_spec-reviews/spec-review-1.md",
      "タスク/0001_a/仕様レビュー 2.md": "_tasks/0001_a/_spec-reviews/spec-review-2.md",
      "タスク/0001_a/レビュー 3.md": "_tasks/0001_a/_impl-reviews/impl-review-3.md",
      "タスク/0001_a/メモ.md": "_tasks/0001_a/メモ.md",
      "タスク/0001_a/.kickoff-task.json": "_tasks/0001_a/.kickoff-task.json",
    },
  );
  assert.deepEqual(after("notes", "タスク/0002_b/b 仕様書.html", "タスク/0002_b/設計/設計.md", "タスク/0002_b/設計/図/a.png", "タスク/0002_b/実装後レビュー/実装後レビュー 2 回目.md", "タスク/0002_b/実装後レビュー/画面.png"), {
    "タスク/0002_b/b 仕様書.html": "_tasks/0002_b/_spec/b 仕様書.html",
    "タスク/0002_b/設計/設計.md": "_tasks/0002_b/_design/design.md",
    "タスク/0002_b/設計/図/a.png": "_tasks/0002_b/_design/図/a.png",
    "タスク/0002_b/実装後レビュー/実装後レビュー 2 回目.md": "_tasks/0002_b/_impl-reviews/impl-review-2.md",
    "タスク/0002_b/実装後レビュー/画面.png": "_tasks/0002_b/_impl-reviews/画面.png",
  });
});

test("決まった名前がぶつかったら、種類のフォルダの中のものが先に取り、もう 1 つは元の名前のまま同じフォルダに入る", () => {
  const plan = planArea("notes", entries("タスク/0001_a/設計.md", "タスク/0001_a/実装設計.md", "タスク/0001_a/設計/設計.md"));
  assert.deepEqual(Object.fromEntries(plan.files.map((f) => [f.was, f.path])), {
    "タスク/0001_a/設計/設計.md": "_tasks/0001_a/_design/design.md",
    "タスク/0001_a/設計.md": "_tasks/0001_a/_design/設計.md",
    "タスク/0001_a/実装設計.md": "_tasks/0001_a/_design/実装設計.md",
  });
  assert.deepEqual(plan.renamedAside, ["_tasks/0001_a/_design/設計.md", "_tasks/0001_a/_design/実装設計.md"]);
  // 頭の印の付いた仕様書は、名前を変えずに入れる
  assert.deepEqual(after("notes", "タスク/0003_c/【済】c.md"), { "タスク/0003_c/【済】c.md": "_tasks/0003_c/_spec/【済】c.md" });
});

test("新しいフォルダがもうあれば中を 1 つずつ移し、同じ名前のファイルは古いほうに残す。空になった古いフォルダは消す", () => {
  const plan = planArea("notes", entries("タスク/0001_a/a.md", "タスク/0002_b/メモ.md", "_tasks/0002_b/メモ.md", "録音/1/1.md", "_recordings/2/2.md"));
  assert.deepEqual(Object.fromEntries(plan.files.map((f) => [f.was, f.path])), {
    "タスク/0001_a/a.md": "_tasks/0001_a/_spec/a.md",
    "タスク/0002_b/メモ.md": "タスク/0002_b/メモ.md",
    "_tasks/0002_b/メモ.md": "_tasks/0002_b/メモ.md",
    "録音/1/1.md": "_recordings/1/1.md",
    "_recordings/2/2.md": "_recordings/2/2.md",
  });
  assert.deepEqual(plan.moves.kept, ["タスク/0002_b/メモ.md"]);
  assert.deepEqual(plan.steps.filter((s) => s.op === "rmdir"), [{ op: "rmdir", path: "録音" }]);
  assert.equal(movedPath("notes", plan.moves, "タスク/0002_b/メモ.md"), "タスク/0002_b/メモ.md");
});

test("タスク候補・番号のないフォルダ・決めておいたタスク・AI に見せないノート・濁点を分けた名前", () => {
  assert.deepEqual(after("notes", "タスク/タスク候補/設計/x.md", "タスク/テンプレート/設計.md", "タスク/0018_リファクタ/【済】リファクタ 計画書.html", "タスク/0018_リファクタ/計画/設計.md"), {
    "タスク/タスク候補/設計/x.md": "_tasks/_candidates/設計/x.md",
    "タスク/テンプレート/設計.md": "_tasks/テンプレート/設計.md",
    "タスク/0018_リファクタ/【済】リファクタ 計画書.html": "_tasks/0018_リファクタ/_design/【済】リファクタ 計画書.html",
    "タスク/0018_リファクタ/計画/設計.md": "_tasks/0018_リファクタ/計画/設計.md",
  });
  assert.deepEqual(after("ai_hidden", "録音/1/1.md", "タスク/0001_a/設計.md"), { "録音/1/1.md": "_recordings/1/1.md", "タスク/0001_a/設計.md": "タスク/0001_a/設計.md" });
  const nfd = "タスク/0004_ガ/仕様レビュー/仕様レビュー 1 回目.md".normalize("NFD");
  const plan = planArea("notes", entries(nfd));
  assert.deepEqual(plan.files, [{ was: nfd, path: `_tasks/${"0004_ガ".normalize("NFD")}/_spec-reviews/spec-review-1.md` }]);
  assert.deepEqual(plan.steps[0], { op: "rename", from: "タスク".normalize("NFD"), to: "_tasks" });
});

test("名前の決まりに当たらない前からの仕様書は、決めておいた行き先へ入れる", () => {
  for (const file of ["0005_a/スマホ連携 サーバー構成の比較と案（図）.html", "0018_a/【済】リファクタ 方針.html", "0022_a/テストを軽くする 方針.html", "0001_a/仕様書.md", "0119_a/仕様.md", "0120_a/仕様.md"]) {
    const was = `タスク/${file}`;
    assert.deepEqual(after("notes", was), { [was]: `_tasks/${file.replace("/", "/_spec/")}` });
  }
  for (const file of ["0120_a/タスク開始ポップオーバーのチャットと AI の見せ方.md", "0001_a/ウインドウバーのアプリの並び順を固定し、区切り線を入れる.md"]) assert.deepEqual(after("notes", `タスク/${file}`), { [`タスク/${file}`]: `_tasks/${file}` });
});

test("仕様の本文が別の名前のファイルにあるタスクは、本文を仕様書のフォルダに入れ、タスクと同じ名前のまとめは残す", () => {
  const [folder, summary] = ["0119_GitHub 紐づけの AI 操作と状態表示", "GitHub 紐づけの AI 操作と状態表示.md"];
  const { files, moves } = planArea("notes", entries(`タスク/${folder}/仕様.md`, `タスク/${folder}/${summary}`));
  const want = { [`タスク/${folder}/仕様.md`]: `_tasks/${folder}/_spec/仕様.md`, [`タスク/${folder}/${summary}`]: `_tasks/${folder}/${summary}` };
  assert.deepEqual(Object.fromEntries(files.map((f) => [f.was, f.path])), want);
  // 残したまとめのパスを、名前の決まりで仕様書のフォルダへ読み替えない
  for (const [from, to] of Object.entries(want)) assert.equal(movedPath("notes", moves, from), to);
  assert.deepEqual(planArea("notes", entries(...Object.values(want))).steps, []);
  // 同じ番号の、ほかのプロジェクトのタスクは、いつもの決まりのまま
  assert.deepEqual(after("notes", "タスク/0119_別/別.md"), { "タスク/0119_別/別.md": "_tasks/0119_別/_spec/別.md" });
});

test("動かし終えた一覧からもう一度作ると、手順はない", () => {
  const first = planArea("notes", entries("タスク/0001_a/a.md", "タスク/0001_a/設計/設計.md", "タスク/0001_a/設計.md", "録音/1/1.md"));
  assert.deepEqual(planArea("notes", entries(...first.files.map((f) => f.path))).steps, []);
});

test("前のパスは、動かした手順をたどって新しいパスになる。もうないものは名前の決まりで決め、新しいパスは変わらない", () => {
  const { moves } = planArea("notes", entries("タスク/0001_a/設計.md", "タスク/0001_a/設計/設計.md", "録音/1/1.md"));
  const cases: [string, string][] = [
    ["タスク/0001_a/設計.md", "_tasks/0001_a/_design/設計.md"],
    ["タスク/0001_a/設計", "_tasks/0001_a/_design"],
    ["タスク/0001_a", "_tasks/0001_a"],
    ["タスク", "_tasks"],
    ["録音/1/1.md".normalize("NFD"), "_recordings/1/1.md"],
    // もうないもの
    ["タスク/0009_z/仕様レビュー 2.md", "_tasks/0009_z/_spec-reviews/spec-review-2.md"],
    ["タスク/タスク候補/x.md", "_tasks/_candidates/x.md"],
    ["メモ/タスク/設計.md", "メモ/タスク/設計.md"],
  ];
  for (const [from, to] of cases) {
    assert.equal(movedPath("notes", moves, from), to);
    assert.equal(movedPath("notes", moves, to), to);
  }
});

test("ゴミ箱の中身: フォルダなら中も新しい形にし、ファイル 1 つなら名前と戻す先を変える", () => {
  assert.deepEqual(planStored("notes", "タスク/0001_a", true, entries("設計.md", "設計/図.png")), {
    origin: "_tasks/0001_a",
    steps: [
      { op: "rename", from: "0001_a/設計", to: "0001_a/_design" },
      { op: "rename", from: "0001_a/設計.md", to: "0001_a/_design/design.md" },
    ],
    files: [
      { was: "0001_a/設計/図.png", path: "0001_a/_design/図.png" },
      { was: "0001_a/設計.md", path: "0001_a/_design/design.md" },
    ],
  });
  assert.deepEqual(planStored("notes", "タスク/0001_a/設計.md", false, []), {
    origin: "_tasks/0001_a/_design/design.md",
    steps: [{ op: "rename", from: "設計.md", to: "design.md" }],
    files: [{ was: "設計.md", path: "design.md" }],
  });
  assert.deepEqual(planStored("notes", "タスク/0001_a/設計", true, entries("設計.md")).steps, [
    { op: "rename", from: "設計/設計.md", to: "設計/design.md" },
    { op: "rename", from: "設計", to: "_design" },
  ]);
  assert.deepEqual(planStored("notes", "メモ.md", false, []), { origin: "メモ.md", steps: [], files: [{ was: "メモ.md", path: "メモ.md" }] });
});
