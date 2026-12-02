import assert from "node:assert/strict";
import vm from "node:vm";
import { test } from "vitest";
import { OFFICE_FRAME_HTML, OFFICE_FRAME_MESSAGES as M, OFFICE_FRAME_SCRIPT, officeFrameCsp, officeFrameReply } from "./officeFrame";

test("officeFrameCsp: スクリプトは中のスクリプトのハッシュと Blob だけ、画像・フォント・音と動画は blob: と data: だけで、外へは読み込み・通信ができない", () => {
  const csp = officeFrameCsp("abc=");
  const directives = new Map(csp.split("; ").map((d) => [d.slice(0, d.indexOf(" ")), d.slice(d.indexOf(" ") + 1)]));
  assert.equal(directives.get("default-src"), "'none'");
  assert.equal(directives.get("script-src"), "'sha256-abc=' blob:");
  assert.equal(directives.get("style-src"), "'unsafe-inline'");
  for (const name of ["img-src", "font-src", "media-src"]) assert.equal(directives.get(name), "blob: data:", name);
  for (const name of ["connect-src", "frame-src", "form-action", "base-uri"]) assert.equal(directives.get(name), "'none'", name);
  // URL・'self'・何でも許す書き方・eval を含まない（スクリプトのインラインは許さないので、文書に入れたイベントの属性も動かない）
  assert.doesNotMatch(csp, /https?:|'self'|\*|'unsafe-eval'/);
  assert.doesNotMatch(directives.get("script-src") ?? "", /'unsafe-inline'/);
});

test("OFFICE_FRAME_HTML: 書いたままのスクリプトは OFFICE_FRAME_SCRIPT の 1 つだけで、描く先（#root）のあとに置き、外を読む要素を持たない", () => {
  assert.equal(OFFICE_FRAME_HTML.split("<script").length - 1, 1);
  assert.ok(OFFICE_FRAME_HTML.includes(`<div id="root"></div><script>${OFFICE_FRAME_SCRIPT}</script>`));
  assert.doesNotMatch(OFFICE_FRAME_HTML, /\bsrc=|\bhref=|<link|<img|<iframe/i);
  // 見た目に外の画像・フォントを書かない
  assert.doesNotMatch(OFFICE_FRAME_HTML, /url\(|@import|@font-face/);
  // リンクの宛先の DNS を先読みさせない（CSP では止まらない）
  assert.ok(OFFICE_FRAME_HTML.includes('<meta http-equiv="x-dns-prefetch-control" content="off">'));
});

test("officeFrameReply: 決まった形だけを読み、ほかの形・型の違う値・外から中への頼みは捨てる（理由の文は長さを切る）", () => {
  assert.deepEqual(officeFrameReply({ type: M.ready }), { type: "ready" });
  assert.deepEqual(officeFrameReply({ type: M.rendered, extra: "<script>" }), { type: "rendered" });
  assert.deepEqual(officeFrameReply({ type: M.failed, message: "壊れたファイル" }), { type: "failed", message: "壊れたファイル" });
  const long = officeFrameReply({ type: M.failed, message: "あ".repeat(5_000) });
  assert.equal(long?.type === "failed" ? long.message.length : -1, 500);
  for (const bad of [
    null,
    undefined,
    M.ready,
    { type: "kickoff-mermaid-ready" },
    { type: M.failed },
    { type: M.failed, message: { toString: () => "x" } },
    { type: M.render, kind: "docx", scripts: [], data: null },
    { type: M.status },
  ]) {
    assert.equal(officeFrameReply(bad), null, JSON.stringify(bad));
  }
});

/** 枠の中のスクリプトを、偽の窓・文書の上で動かす（parent から送った体の postMessage と、中から parent へ送った知らせを受ける） */
function runFrameScript(globals: Record<string, unknown> = {}) {
  const posts: unknown[] = [];
  // 枠の中（別の realm）で作った値は、比べられるよう JSON で写して受ける
  const parent = { postMessage: (data: unknown) => void posts.push(JSON.parse(JSON.stringify(data))) };
  let listener: ((e: { source: unknown; data: unknown }) => void) | undefined;
  const scripts: { src: string; onload?: () => void }[] = [];
  const blobs: unknown[] = [];
  const styles: [string, string][] = [];
  const root = { clientWidth: 800, querySelector: () => null };
  const context: Record<string, unknown> = {
    parent,
    addEventListener: (type: string, fn: typeof listener) => type === "message" && (listener = fn),
    Blob: class {
      constructor(parts: unknown[]) {
        blobs.push(JSON.parse(JSON.stringify(parts)));
      }
    },
    URL: { createObjectURL: () => "blob:null/1", revokeObjectURL: () => undefined },
    ResizeObserver: class {
      observe() {}
    },
    CSS: { supports: (_p: string, v: string) => v.startsWith("#") },
    document: {
      getElementById: () => root,
      createElement: () => ({ src: "" }),
      head: { append: (s: { src: string; onload?: () => void }) => scripts.push(s) },
      documentElement: { style: { setProperty: (name: string, value: string) => void styles.push([name, value]) } },
    },
    ...globals,
  };
  context.window = context;
  vm.runInNewContext(OFFICE_FRAME_SCRIPT, context);
  const send = (data: unknown, source: unknown = parent) => listener?.({ source, data });
  // 枠の中の ArrayBuffer（instanceof は枠の realm の物で確かめるため）
  const buffer = () => vm.runInContext("new ArrayBuffer(4)", context) as ArrayBuffer;
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
  return { posts, scripts, blobs, styles, root, send, buffer, tick };
}

test("枠の中のスクリプト: parent からの決まった形の頼みだけを 1 回受け、部品を Blob で順に読んでから描き、結果を返す（status で送り直す）", async () => {
  const calls: unknown[][] = [];
  const frame = runFrameScript({
    JSZip: {},
    docx: { renderAsync: async (...args: unknown[]) => void calls.push(args) },
  });
  assert.deepEqual(frame.posts, [{ type: M.ready }]);
  // 描く前の status には何も返さない
  frame.send({ type: M.status });
  assert.equal(frame.posts.length, 1);

  // parent でない窓・知らない種類・形の違う頼みは受けない
  const data = frame.buffer();
  frame.send({ type: M.render, kind: "docx", scripts: ["a"], data }, {});
  frame.send({ type: M.render, kind: "xlsx", scripts: ["a"], data });
  frame.send({ type: M.render, kind: "constructor", scripts: ["a"], data });
  frame.send({ type: M.render, kind: "docx", scripts: "a", data });
  frame.send({ type: M.render, kind: "docx", scripts: [1], data });
  // 枠の ArrayBuffer でない data（postMessage で渡した中身は枠の realm の物になる）
  frame.send({ type: M.render, kind: "docx", scripts: ["a"], data: new ArrayBuffer(4) });
  assert.equal(frame.scripts.length, 0);

  // 部品は渡した順に 1 つずつ読む（前のものを読み終えてから次）。地の色は色として読めるものだけ
  frame.send({ type: M.render, kind: "docx", scripts: ["jszip", "docx"], data, background: "#1e1e1e" });
  frame.send({ type: M.render, kind: "docx", scripts: ["2 回目"], data });
  assert.deepEqual(frame.styles, [["--bg", "#1e1e1e"]]);
  assert.equal(frame.scripts.length, 1);
  assert.equal(frame.scripts[0].src, "blob:null/1");
  frame.scripts[0].onload?.();
  await frame.tick();
  assert.equal(frame.scripts.length, 2);
  frame.scripts[1].onload?.();
  await frame.tick();
  assert.deepEqual(frame.blobs, [["jszip"], ["docx"]]);
  // 描く先は #root、文書の中の HTML の塊（altChunk）は描かない
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], frame.root);
  assert.equal((calls[0][3] as { renderAltChunks: boolean }).renderAltChunks, false);
  assert.deepEqual(frame.posts.at(-1), { type: M.rendered });

  // 裏のタブで取りこぼした結果を送り直す
  frame.send({ type: M.status });
  assert.deepEqual(frame.posts.slice(-2), [{ type: M.rendered }, { type: M.rendered }]);
});

test("枠の中のスクリプト: 部品が読み込めない・描けないときは理由を返す（色として読めない地の色は使わない）", async () => {
  const frame = runFrameScript();
  frame.send({ type: M.render, kind: "pptx", scripts: ["x"], data: frame.buffer(), background: "url(https://evil.example/)" });
  assert.deepEqual(frame.styles, []);
  frame.scripts[0].onload?.();
  await frame.tick();
  assert.deepEqual(frame.posts.at(-1), { type: M.failed, message: "PowerPoint の部品を読み込めませんでした" });

  const broken = runFrameScript({ pptxPreview: { init: () => ({ preview: async () => Promise.reject(new Error("壊れたファイル")) }) } });
  broken.send({ type: M.render, kind: "pptx", scripts: [], data: broken.buffer() });
  await broken.tick();
  assert.deepEqual(broken.posts.at(-1), { type: M.failed, message: "壊れたファイル" });
});
