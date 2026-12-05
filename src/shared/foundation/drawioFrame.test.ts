import assert from "node:assert/strict";
import { test } from "vitest";
import { DRAWIO_FRAME_HTML, DRAWIO_FRAME_MESSAGES as M, DRAWIO_FRAME_SCRIPT, isDrawioFile } from "./drawioFrame";
import { runRenderFrame } from "./testing/renderFrame";

test("isDrawioFile: .drawio・.dio（大文字も）だけ。書き出した .drawio.svg・.drawio.png や拡張子だけの名前は違う", () => {
  for (const path of ["図.drawio", "a/b/構成.DIO", "x.Drawio"]) assert.equal(isDrawioFile(path), true, path);
  for (const path of ["図.drawio.svg", "図.drawio.png", ".drawio", "drawio", "a.drawio/b.txt", "a.xml"]) assert.equal(isDrawioFile(path), false, path);
});

test("DRAWIO_FRAME_HTML: 中のスクリプトは DRAWIO_FRAME_SCRIPT の 1 つだけで、見た目に外の画像・フォントを書かない", () => {
  assert.equal(DRAWIO_FRAME_HTML.split("<script").length - 1, 1);
  assert.ok(DRAWIO_FRAME_HTML.includes(`<div id="root"></div><script>${DRAWIO_FRAME_SCRIPT}</script>`));
  assert.doesNotMatch(DRAWIO_FRAME_HTML, /url\(|@import|@font-face/);
});

/** 偽の draw.io の部品（作った図の設定・画像の場所の解き方・外へ出る道を閉じたかを見る） */
function fakeViewer() {
  const made: { config: Record<string, unknown>; el: unknown }[] = [];
  class GraphViewer {
    getImageUrl(url: string) {
      return `https://viewer.example/${url}`;
    }
    showLightbox() {
      return "opened";
    }
    static createViewerForElement(el: { attrs: Record<string, string> }, done: () => void) {
      made.push({ config: JSON.parse(el.attrs["data-mxgraph"]) as Record<string, unknown>, el });
      done();
    }
  }
  class Graph {
    openLink() {
      return "opened";
    }
  }
  const editor = { suppressNewWindows: false };
  const stencils = { allowEval: true };
  return { made, GraphViewer, Graph, editor, stencils, globals: { GraphViewer, Graph, Editor: editor, mxStencilRegistry: stencils } };
}

/** 偽の DOMParser（根の名前と、読めなかった印 parsererror の有無を決める） */
const parserFor = (root: string | null, broken = false) =>
  class {
    parseFromString() {
      return { documentElement: root === null ? null : { nodeName: root }, getElementsByTagName: (name: string) => (broken && name === "parsererror" ? [{}] : []) };
    }
  };

/** 描く頼みを受けられる要素（div の属性を覚える） */
const documentExtras = { createElement: () => ({ src: "", attrs: {} as Record<string, string>, setAttribute(this: { attrs: Record<string, string> }, k: string, v: string) { this.attrs[k] = v; } }) };

const IMAGE = "data:image/svg+xml;base64,PHN2Zy8+";

test("draw.io の枠: 図の文字・暗い色・画像の表の形の頼みだけを受け、外へ出る道を閉じてから、帯をページ・拡大縮小などに絞った図を作る", async () => {
  const viewer = fakeViewer();
  const frame = runRenderFrame(DRAWIO_FRAME_SCRIPT, { globals: { ...viewer.globals, DOMParser: parserFor("mxfile") }, document: documentExtras });
  // 形の違う頼みは受けない
  frame.send({ type: M.render, scripts: [], xml: 1, dark: false, images: {} });
  frame.send({ type: M.render, scripts: [], xml: "<mxfile/>", dark: "yes", images: {} });
  frame.send({ type: M.render, scripts: [], xml: "<mxfile/>", dark: false, images: [] });
  frame.send({ type: M.render, scripts: [], xml: "<mxfile/>", dark: false, images: null });
  await frame.tick();
  assert.equal(viewer.made.length, 0);

  frame.send({ type: M.render, scripts: [], xml: "<mxfile/>", dark: true, images: { "img/lib/azure2/vm.svg": IMAGE, "img/lib/bad.svg": "https://evil.example/x.svg" } });
  await frame.tick();
  assert.deepEqual(frame.posts.at(-1), { type: M.rendered });
  assert.equal(viewer.made.length, 1);
  const { config } = viewer.made[0];
  assert.equal(config.xml, "<mxfile/>");
  // 暗い色は部品が読む文字で渡し、スクロールバーの色も合わせる
  assert.equal(config["dark-mode"], "dark");
  assert.equal(frame.inFrame<string>("document.documentElement.style.colorScheme"), "dark");
  assert.equal(config.lightbox, false);
  assert.equal(config.toolbar, "pages zoom layers tags");
  assert.deepEqual(frame.appended, [viewer.made[0].el]);

  // 新しいウィンドウ・リンクの移動・ライトボックス・JS の図形の eval を止める
  assert.equal(viewer.editor.suppressNewWindows, true);
  assert.equal(viewer.stencils.allowEval, false);
  assert.equal(new viewer.Graph().openLink(), null);
  assert.equal(new viewer.GraphViewer().showLightbox(), undefined);
  // 画像の図形は渡された data: だけ（先頭の / は外して引く）。data: でないもの・ないものは部品の既定のまま
  const v = new viewer.GraphViewer();
  assert.equal(v.getImageUrl("img/lib/azure2/vm.svg"), IMAGE);
  assert.equal(v.getImageUrl("/img/lib/azure2/vm.svg"), IMAGE);
  assert.equal(v.getImageUrl("img/lib/bad.svg"), "https://viewer.example/img/lib/bad.svg");
  assert.equal(v.getImageUrl("img/lib/none.svg"), "https://viewer.example/img/lib/none.svg");
  assert.equal(v.getImageUrl("constructor"), "https://viewer.example/constructor");
});

test("draw.io の枠: 部品がない・図として読めない XML（壊れている・根が違う）は描かずに理由を返す", async () => {
  const missing = runRenderFrame(DRAWIO_FRAME_SCRIPT, { globals: { DOMParser: parserFor("mxfile") }, document: documentExtras });
  missing.send({ type: M.render, scripts: [], xml: "<mxfile/>", dark: false, images: {} });
  await missing.tick();
  assert.deepEqual(missing.posts.at(-1), { type: M.failed, message: "draw.io の部品を読み込めませんでした" });

  for (const parser of [parserFor("mxfile", true), parserFor("html"), parserFor(null)]) {
    const viewer = fakeViewer();
    const frame = runRenderFrame(DRAWIO_FRAME_SCRIPT, { globals: { ...viewer.globals, DOMParser: parser }, document: documentExtras });
    frame.send({ type: M.render, scripts: [], xml: "<html/>", dark: false, images: {} });
    await frame.tick();
    assert.deepEqual(frame.posts.at(-1), { type: M.failed, message: "draw.io の図として読めませんでした" });
    assert.equal(viewer.made.length, 0);
  }
});
