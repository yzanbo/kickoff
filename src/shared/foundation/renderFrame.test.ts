import assert from "node:assert/strict";
import { test } from "vitest";
import { renderFrameCsp, renderFrameHtml, renderFrameMessages, renderFrameReply, renderFrameScript } from "./renderFrame";
import { runRenderFrame } from "./testing/renderFrame";

const M = renderFrameMessages("sample");

test("renderFrameMessages: 枠の名前を頭に付け、ほかの枠の知らせと取り違えない", () => {
  assert.deepEqual(M, { ready: "kickoff-sample-ready", render: "kickoff-sample-render", status: "kickoff-sample-status", rendered: "kickoff-sample-rendered", failed: "kickoff-sample-failed" });
});

test("renderFrameCsp: スクリプトは中のスクリプトのハッシュと Blob だけ、画像・フォント・音と動画は blob: と data: だけで、外へは読み込み・通信ができない", () => {
  const csp = renderFrameCsp("abc=");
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

test("renderFrameHtml: 書いたままのスクリプトは渡したものの 1 つだけで、描く先（#root）のあとに置き、外を読む要素を持たない", () => {
  const html = renderFrameHtml("#root{padding:0}", "void 0");
  assert.equal(html.split("<script").length - 1, 1);
  assert.ok(html.includes('<div id="root"></div><script>void 0</script>'));
  assert.doesNotMatch(html, /\bsrc=|\bhref=|<link|<img|<iframe/i);
  // リンクの宛先の DNS を先読みさせない（CSP では止まらない）
  assert.ok(html.includes('<meta http-equiv="x-dns-prefetch-control" content="off">'));
});

test("renderFrameReply: 決まった形だけを読み、ほかの形・型の違う値・外から中への頼み・ほかの枠の知らせは捨てる（理由の文は長さを切る）", () => {
  assert.deepEqual(renderFrameReply(M, { type: M.ready }), { type: "ready" });
  assert.deepEqual(renderFrameReply(M, { type: M.rendered, extra: "<script>" }), { type: "rendered" });
  assert.deepEqual(renderFrameReply(M, { type: M.failed, message: "壊れたファイル" }), { type: "failed", message: "壊れたファイル" });
  const long = renderFrameReply(M, { type: M.failed, message: "あ".repeat(5_000) });
  assert.equal(long?.type === "failed" ? long.message.length : -1, 500);
  for (const bad of [
    null,
    undefined,
    M.ready,
    { type: "kickoff-office-ready" },
    { type: M.failed },
    { type: M.failed, message: { toString: () => "x" } },
    { type: M.render, scripts: [] },
    { type: M.status },
  ]) {
    assert.equal(renderFrameReply(M, bad), null, JSON.stringify(bad));
  }
});

/** 頼みの ok が true のときだけ受け、渡した text を描いた印にする種類（「壊す」は描けない） */
const SAMPLE = renderFrameScript(
  M,
  `
  const accept = (d) => d.ok === true;
  const render = async (d) => { if (d.text === "壊す") throw new Error("壊れた図"); window.drawn.push(d.text); };
`,
);

test("枠の中のスクリプト: parent からの決まった形の頼みだけを 1 回受け、部品を Blob で順に読んでから描き、結果を返す（status で送り直す）", async () => {
  const drawn: string[] = [];
  const frame = runRenderFrame(SAMPLE, { globals: { drawn } });
  assert.deepEqual(frame.posts, [{ type: M.ready }]);
  // 描く前の status には何も返さない
  frame.send({ type: M.status });
  assert.equal(frame.posts.length, 1);

  // parent でないウィンドウ・種類の確かめに通らない頼み・部品の形の違う頼みは受けない
  frame.send({ type: M.render, ok: true, scripts: ["a"] }, {});
  frame.send({ type: M.render, ok: false, scripts: ["a"] });
  frame.send({ type: M.render, ok: true, scripts: "a" });
  frame.send({ type: M.render, ok: true, scripts: [1] });
  assert.equal(frame.scripts.length, 0);

  // 部品は渡した順に 1 つずつ読む（前のものを読み終えてから次）。地の色は色として読めるものだけ
  frame.send({ type: M.render, ok: true, scripts: ["one", "two"], text: "図", background: "#1e1e1e" });
  frame.send({ type: M.render, ok: true, scripts: ["2 回目"], text: "2 回目" });
  assert.deepEqual(frame.styles, [["--bg", "#1e1e1e"]]);
  assert.equal(frame.scripts.length, 1);
  assert.equal(frame.scripts[0].src, "blob:null/1");
  frame.scripts[0].onload?.();
  await frame.tick();
  assert.equal(frame.scripts.length, 2);
  frame.scripts[1].onload?.();
  await frame.tick();
  assert.deepEqual(frame.blobs, [["one"], ["two"]]);
  assert.deepEqual(drawn, ["図"]);
  assert.deepEqual(frame.posts.at(-1), { type: M.rendered });

  // 裏のタブで取りこぼした結果を送り直す
  frame.send({ type: M.status });
  assert.deepEqual(frame.posts.slice(-2), [{ type: M.rendered }, { type: M.rendered }]);
});

test("枠の中のスクリプト: 描けないときは理由を返す（色として読めない地の色は使わない）", async () => {
  const frame = runRenderFrame(SAMPLE, { globals: { drawn: [] } });
  frame.send({ type: M.render, ok: true, scripts: [], text: "壊す", background: "url(https://evil.example/)" });
  await frame.tick();
  assert.deepEqual(frame.styles, []);
  assert.deepEqual(frame.posts.at(-1), { type: M.failed, message: "壊れた図" });
});
