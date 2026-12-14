import assert from "node:assert/strict";
import { test } from "vitest";
import { imageFiles } from "./imageInput";

test("画像だけを入力順に取り出す。名前のないスクリーンショットと種類が不明な画像も拾う", () => {
  const screen = new File([], "", { type: "image/png" });
  const text = new File([], "メモ.txt", { type: "text/plain" });
  const photo = new File([], "風景.JPEG");
  assert.deepEqual(imageFiles([screen, text, photo]), [screen, photo]);
  assert.deepEqual(imageFiles([text]), []);
});
