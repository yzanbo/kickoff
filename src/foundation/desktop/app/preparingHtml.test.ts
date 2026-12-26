import assert from "node:assert/strict";
import { test } from "vitest";
import { awaitsPage, preparingHtml } from "./preparingHtml";

test("詰め直しの案内は、まだ何も読み込んでいないウィンドウにだけ出す（コアを作り直したときに、本物の画面を案内に替えない）", () => {
  assert.deepEqual(["", "data:text/html;charset=utf-8,x", "http://localhost:5173/", "http://localhost:5173/#/projects/1"].map(awaitsPage), [true, true, false, false]);
  assert.match(preparingHtml("#fff"), /データベースの準備をしています/);
});
