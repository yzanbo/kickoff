// draw.io の図（.drawio・.dio）を描く閉じた枠のページ（コアが /drawio-frame で配る。ノートとファイルのタブが使う）。
// 描く部品（draw.io の公式の表示の部品と全図形の束。src/foundation/ui/kit/drawio/vendor）は中で innerHTML を多く使い、
// 既定では外のサイト（図形・フォント・数式・記録）へ読みに行くので、外へ一切通信できない閉じた枠で描く（守りとやり取りは renderFrame.ts）。
// 画像の図形（draw.io の img/lib の下）は、画面が図に要る分だけ data: にして渡す

import { renderFrameHtml, renderFrameMessages, renderFrameScript } from "./renderFrame";

/** draw.io の図のファイルの拡張子（小文字・「.」なし）。図を書き出した .drawio.svg・.drawio.png はふつうの画像として見せる */
export const DRAWIO_EXTENSIONS = ["drawio", "dio"] as const;

/** draw.io の図のファイルか（拡張子の大文字・小文字は問わない） */
export function isDrawioFile(path: string): boolean {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 && (DRAWIO_EXTENSIONS as readonly string[]).includes(name.slice(dot + 1).toLowerCase());
}

/** 枠のページの場所（コアの認証の外。開発版は Vite がコアへ回す） */
export const DRAWIO_FRAME_PATH = "/drawio-frame";

/** 枠と画面のやり取りの種類（render の頼みに xml（ファイルの文字）・dark（暗い色で描く）・images（img/lib の下のパス → data: の URL）を足す） */
export const DRAWIO_FRAME_MESSAGES = renderFrameMessages("drawio");

/**
 * 枠のページの中のスクリプトの、draw.io の部分。根が mxfile か mxGraphModel の XML だけを部品に渡す（壊れた XML で何も描かないまま終わらせず理由を返す）。
 * 部品を読んだあと、外へ出る道を閉じる（新しい窓・リンクの移動・ライトボックス・JS の図形を取りにいって eval する）。
 * 画像の図形は渡された data: だけを使い、ほかの相対パスは部品の既定のまま（外は CSP で止まる）。帯はページ・拡大縮小・レイヤー・タグだけ
 */
const DRAWIO_FRAME_BODY = `
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const accept = (d) => typeof d.xml === "string" && typeof d.dark === "boolean" && typeof d.images === "object" && d.images !== null && !Array.isArray(d.images);
  const checkXml = (xml) => {
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    const top = doc.documentElement;
    if (doc.getElementsByTagName("parsererror").length > 0 || !top || (top.nodeName !== "mxfile" && top.nodeName !== "mxGraphModel")) throw new Error("draw.io の図として読めませんでした");
  };
  const render = async (d) => {
    const { GraphViewer, Graph, Editor, mxStencilRegistry } = window;
    if (!GraphViewer || !Graph || !mxStencilRegistry) throw new Error("draw.io の部品を読み込めませんでした");
    checkXml(d.xml);
    if (Editor) Editor.suppressNewWindows = true;
    Graph.prototype.openLink = () => null;
    GraphViewer.prototype.showLightbox = () => {};
    mxStencilRegistry.allowEval = false;
    const images = d.images;
    const imageUrl = GraphViewer.prototype.getImageUrl;
    GraphViewer.prototype.getImageUrl = function (url) {
      const key = typeof url === "string" ? url.replace(/^[/]+/, "") : "";
      const found = own(images, key) ? images[key] : null;
      return typeof found === "string" && found.startsWith("data:image/") ? found : imageUrl.call(this, url);
    };
    // 暗い色は部品に "dark" / "light" の文字で伝える（true では暗くならない）。スクロールバーも同じ色にする
    document.documentElement.style.colorScheme = d.dark ? "dark" : "light";
    const el = document.createElement("div");
    el.className = "mxgraph";
    el.setAttribute("data-mxgraph", JSON.stringify({ xml: d.xml, toolbar: "pages zoom layers tags", "toolbar-nohide": true, nav: true, lightbox: false, "dark-mode": d.dark ? "dark" : "light", "auto-fit": true, resize: true, center: true }));
    root.append(el);
    await new Promise((resolve) => GraphViewer.createViewerForElement(el, resolve));
  };
`;

/** 枠のページの中のスクリプト（CSP はこの文字のハッシュだけを許す。コアが renderFrameCsp で） */
export const DRAWIO_FRAME_SCRIPT = renderFrameScript(DRAWIO_FRAME_MESSAGES, DRAWIO_FRAME_BODY);

/**
 * 枠のページの見た目（地の色は画面から受ける）。根に高さの下限を付けない: 狭い欄では部品の帯が枠より広く横のスクロールバーが出るので、
 * 下限があるとその分だけ縦にもはみ出し、縦のスクロールバーまで出る
 */
const DRAWIO_FRAME_STYLE = ["html,body{margin:0;background:var(--bg,#fff);}", "#root{box-sizing:border-box;padding:16px;}"].join("");

/** 枠のページの全体 */
export const DRAWIO_FRAME_HTML = renderFrameHtml(DRAWIO_FRAME_STYLE, DRAWIO_FRAME_SCRIPT);
