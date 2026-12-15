import assert from "node:assert/strict";
import { test } from "vitest";
import { CodeEditor, type CodeEditorProps, type MonacoEditorInstance, type MonacoTextModel } from "./index";

test("files/ui の入口から CodeEditor の遅延読み込みと型を出している", () => {
  assert.ok(CodeEditor);
  // 型の公開が壊れていないことをコンパイル時に確かめる
  const _check = (p: CodeEditorProps, e?: MonacoEditorInstance, m?: MonacoTextModel) => ({ p, e, m });
  assert.equal(typeof _check, "function");
});
