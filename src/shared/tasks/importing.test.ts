import assert from "node:assert/strict";
import { test } from "vitest";
import { importStateOf, numberedChatTitle, unmarkedFolderName } from "./importing";

test("取り込んだあとの状態: 控えがあれば控え、なければ名前の頭の印、どちらもなければ仕様作成", () => {
  const backup = { state: "implementing" as const, steps_total: 3, steps_checked: 1 };
  assert.equal(importStateOf({ mark: "done", backup }), "implementing");
  assert.equal(importStateOf({ mark: "impl_waiting", backup: null }), "impl_waiting");
  assert.equal(importStateOf({ mark: null, backup: null }), "spec_writing");
});

test("印を外したフォルダの名前: 番号の部分はそのままで、名前の頭の印だけを外す", () => {
  assert.equal(unmarkedFolderName("0063_【仕様済】ツールパネルでタスクを管理する"), "0063_ツールパネルでタスクを管理する");
  assert.equal(unmarkedFolderName("0043_【取消】 古い案"), "0043_古い案");
  assert.equal(unmarkedFolderName("00105_【済】桁の多い番号"), "00105_桁の多い番号");
  // 印がない・印だけ・番号のないフォルダの名前の頭の印
  assert.equal(unmarkedFolderName("0007_そのまま"), "0007_そのまま");
  assert.equal(unmarkedFolderName("0008_【済】"), "0008_【済】");
  assert.equal(unmarkedFolderName("【済】控えだけ"), "控えだけ");
});

test("番号で始まるチャットの名前: 「_」と空白の 2 つの形を読み、番号と頭の印を外した名前を返す", () => {
  assert.deepEqual(numberedChatTitle("0063_【仕様済】ツールパネルでタスクを管理する"), { number: 63, title: "ツールパネルでタスクを管理する" });
  assert.deepEqual(numberedChatTitle("0072 【仕様済】ショートカットの一覧と編集"), { number: 72, title: "ショートカットの一覧と編集" });
  assert.deepEqual(numberedChatTitle("0082　失敗したチャット"), { number: 82, title: "失敗したチャット" });
  // 外すと空になるなら名前は変えない
  assert.deepEqual(numberedChatTitle("0090_"), { number: 90, title: null });
  assert.deepEqual(numberedChatTitle("0091 【済】"), { number: 91, title: "【済】" });
});

test("番号で始まらないチャットの名前は読まない（3 桁以下・区切りのない形・途中の番号）", () => {
  for (const title of ["063_短い番号", "0063名前", "設計 0063_の続き", "0000_ゼロ"]) assert.equal(numberedChatTitle(title), null, title);
});
