import assert from "node:assert/strict";
import { test } from "vitest";
import { runRenderFrame } from "@shared/foundation/testing/renderFrame";
import { OFFICE_FRAME_HTML, OFFICE_FRAME_MESSAGES as M, OFFICE_FRAME_SCRIPT } from "./officeFrame";

test("OFFICE_FRAME_HTML: 中のスクリプトは OFFICE_FRAME_SCRIPT の 1 つだけで、見た目に外の画像・フォントを書かない", () => {
  assert.equal(OFFICE_FRAME_HTML.split("<script").length - 1, 1);
  assert.ok(OFFICE_FRAME_HTML.includes(`<div id="root"></div><script>${OFFICE_FRAME_SCRIPT}</script>`));
  assert.doesNotMatch(OFFICE_FRAME_HTML, /url\(|@import|@font-face/);
});

/** Office の枠のスクリプトを動かす（枠の中の ArrayBuffer も作る。postMessage で渡した中身は枠の realm の物になるため） */
function runFrameScript(globals: Record<string, unknown> = {}) {
  const frame = runRenderFrame(OFFICE_FRAME_SCRIPT, { globals });
  return { ...frame, buffer: () => frame.inFrame<ArrayBuffer>("new ArrayBuffer(4)") };
}

test("Office の枠: 知っている種類と枠の ArrayBuffer の頼みだけを受け、Word は JSZip と部品を順に読んでから #root に描く（文書の中の HTML の塊は描かない）", async () => {
  const calls: unknown[][] = [];
  const frame = runFrameScript({
    JSZip: {},
    docx: { renderAsync: async (...args: unknown[]) => void calls.push(args) },
  });
  assert.deepEqual(frame.posts, [{ type: M.ready }]);

  // 知らない種類・形の違う頼みは受けない
  const data = frame.buffer();
  frame.send({ type: M.render, kind: "xlsx", scripts: ["a"], data });
  frame.send({ type: M.render, kind: "constructor", scripts: ["a"], data });
  // 枠の ArrayBuffer でない data
  frame.send({ type: M.render, kind: "docx", scripts: ["a"], data: new ArrayBuffer(4) });
  assert.equal(frame.scripts.length, 0);

  frame.send({ type: M.render, kind: "docx", scripts: ["jszip", "docx"], data });
  frame.scripts[0].onload?.();
  await frame.tick();
  frame.scripts[1].onload?.();
  await frame.tick();
  assert.deepEqual(frame.blobs, [["jszip"], ["docx"]]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], frame.root);
  assert.equal((calls[0][3] as { renderAltChunks: boolean }).renderAltChunks, false);
  assert.deepEqual(frame.posts.at(-1), { type: M.rendered });
});

test("Office の枠: 部品が読み込めない・描けないときは理由を返す", async () => {
  const frame = runFrameScript();
  frame.send({ type: M.render, kind: "pptx", scripts: ["x"], data: frame.buffer() });
  frame.scripts[0].onload?.();
  await frame.tick();
  assert.deepEqual(frame.posts.at(-1), { type: M.failed, message: "PowerPoint の部品を読み込めませんでした" });

  const broken = runFrameScript({ pptxPreview: { init: () => ({ preview: async () => Promise.reject(new Error("壊れたファイル")) }) } });
  broken.send({ type: M.render, kind: "pptx", scripts: [], data: broken.buffer() });
  await broken.tick();
  assert.deepEqual(broken.posts.at(-1), { type: M.failed, message: "壊れたファイル" });
});
