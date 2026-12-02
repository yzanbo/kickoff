// Word・PowerPoint をノートの欄の中に描く閉じた枠のページ（コアが /office-frame で配る）と、画面とのやり取りの形。
// 描く部品（docx-preview・pptx-preview）は文書の中身を innerHTML で書く所があり、細工したファイルでスクリプト・外への読み込みを入れられる恐れがある。
// Kickoff の画面の文書で描くと画面の DOM・Cookie の付く /api に触れられるので、画面とは別の出どころ（sandbox="allow-scripts"・allow-same-origin なし）の枠で描く。
// 枠のページは外へ一切通信できない CSP（画像・フォント・音と動画は枠の中で作った blob: と data: だけ）で、インラインのイベントの属性も動かない。
// 部品のスクリプトとファイルの中身は画面が postMessage で渡し、スクリプトは枠の中で Blob にして読む（Mermaid の枠と同じ。mermaidFrame.ts）。
// 種類は描く関数の表（OFFICE_FRAME_SCRIPT の renderers）に足していく（Excel の表も同じ枠に足せる形）

import { isolatedFrameCsp } from "@shared/foundation/isolatedFrame";

/** 枠のページの場所（コアの認証の外。開発版は Vite がコアへ回す） */
export const OFFICE_FRAME_PATH = "/office-frame";

/** 枠の中で描ける種類（描く関数は OFFICE_FRAME_SCRIPT の renderers） */
export const OFFICE_FRAME_KINDS = ["docx", "pptx"] as const;
export type OfficeFrameKind = (typeof OFFICE_FRAME_KINDS)[number];

/** 枠と画面のやり取りの種類（postMessage の type） */
export const OFFICE_FRAME_MESSAGES = {
  /** 枠のページを読み込んだ（中 → 外） */
  ready: "kickoff-office-ready",
  /** 描く（外 → 中。kind・scripts（部品のスクリプトの文字。読む順）・data（ファイルの中身の ArrayBuffer）・background（地の色）。1 つの枠で 1 回だけ） */
  render: "kickoff-office-render",
  /** 結果を送り直させる（外 → 中。裏のタブで知らせを受けられなかったとき。まだ描いている途中なら、描き終えたときに送る） */
  status: "kickoff-office-status",
  /** 描けた（中 → 外） */
  rendered: "kickoff-office-rendered",
  /** 描けなかった（中 → 外。message に理由） */
  failed: "kickoff-office-failed",
} as const;

/** 枠から受ける知らせ（形を確かめたもの） */
export type OfficeFrameReply = { type: "ready" } | { type: "rendered" } | { type: "failed"; message: string };

/** 理由の文の長さの上限（枠の中から長い文を送らせない） */
const MESSAGE_MAX = 500;

/** 枠から届いた postMessage の中身を、決まった形のときだけ読む（送り主の窓の確かめは受ける側。ほかの形・余計な型は null。中身は信頼しない） */
export function officeFrameReply(data: unknown): OfficeFrameReply | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  const M = OFFICE_FRAME_MESSAGES;
  switch (d.type) {
    case M.ready:
      return { type: "ready" };
    case M.rendered:
      return { type: "rendered" };
    case M.failed:
      return typeof d.message === "string" ? { type: "failed", message: d.message.slice(0, MESSAGE_MAX) } : null;
    default:
      return null;
  }
}

/**
 * 枠のページの中のスクリプト（ページに 1 つだけの書いたままのスクリプト。CSP はこの文字のハッシュだけを許す）。
 * 外の画面（parent）からの決まった形の頼みだけを受け、部品のスクリプトを Blob にして順に読み、種類の関数で描く。
 * 描くのは枠に幅が付いてから（裏のタブの中で読み込まれると幅が 0 で、ページ・スライドの幅を測れないため）。
 * 描いた物は枠の幅に合わせて縮める（Word はページの幅を超えて広げない・PowerPoint は描いた幅から伸び縮み）。
 * リンクはどこへも移らせない（枠の外へ出る道にしない。文書の中の # だけはその場所へ送る）
 */
export const OFFICE_FRAME_SCRIPT = `(() => {
  const M = ${JSON.stringify(OFFICE_FRAME_MESSAGES)};
  const KINDS = ${JSON.stringify(OFFICE_FRAME_KINDS)};
  const PAD = 16;
  const root = document.getElementById("root");
  const post = (data) => parent.postMessage(data, "*");
  let result = null;
  let started = false;
  const settle = (data) => { result = data; post(data); };
  const fail = (err) => settle({ type: M.failed, message: String((err && err.message) || err || "表示できませんでした") });
  const load = (text) => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
    const s = document.createElement("script");
    s.src = url;
    s.onload = () => { URL.revokeObjectURL(url); resolve(); };
    s.onerror = () => { URL.revokeObjectURL(url); reject(new Error("表示の部品を読み込めませんでした")); };
    document.head.append(s);
  });
  let fit = () => {};
  const zoomTo = (el, natural, max) => () => {
    el.style.zoom = String(Math.max(0.1, Math.min(max, (root.clientWidth - PAD * 2) / natural)));
  };
  new ResizeObserver(() => fit()).observe(root);
  const sized = () => new Promise((resolve) => {
    if (root.clientWidth > 0) return resolve();
    const ro = new ResizeObserver(() => { if (root.clientWidth > 0) { ro.disconnect(); resolve(); } });
    ro.observe(root);
  });
  const renderers = {
    docx: async (data) => {
      if (!window.docx || !window.JSZip) throw new Error("Word の部品を読み込めませんでした");
      await window.docx.renderAsync(data, root, undefined, { inWrapper: true, ignoreLastRenderedPageBreak: true, renderAltChunks: false, renderComments: false, useBase64URL: false, experimental: false });
      const wrapper = root.querySelector(".docx-wrapper");
      if (!wrapper) return;
      const pages = [...wrapper.children].map((el) => el.offsetWidth);
      fit = zoomTo(wrapper, Math.max(1, ...pages), 1);
      fit();
    },
    pptx: async (data) => {
      if (!window.pptxPreview) throw new Error("PowerPoint の部品を読み込めませんでした");
      const width = Math.round(Math.min(1600, Math.max(320, root.clientWidth - PAD * 2)));
      await window.pptxPreview.init(root, { width, mode: "list" }).preview(data);
      const wrapper = root.querySelector(".pptx-preview-wrapper");
      if (!wrapper) return;
      fit = zoomTo(wrapper, width, 2);
      fit();
    },
  };
  addEventListener("click", (e) => {
    const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute("href") || "";
    if (href.startsWith("#")) { try { document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView(); } catch {} }
  }, true);
  addEventListener("submit", (e) => e.preventDefault(), true);
  addEventListener("message", (e) => {
    const d = e.data;
    if (e.source !== parent || !d || typeof d !== "object") return;
    if (d.type === M.status) { if (result) post(result); return; }
    if (d.type !== M.render || started) return;
    if (!KINDS.includes(d.kind) || !Array.isArray(d.scripts) || !d.scripts.every((s) => typeof s === "string") || !(d.data instanceof ArrayBuffer)) return;
    started = true;
    if (typeof d.background === "string" && CSS.supports("background-color", d.background)) document.documentElement.style.setProperty("--bg", d.background);
    (async () => {
      for (const s of d.scripts) await load(s);
      await sized();
      await renderers[d.kind](d.data);
      settle({ type: M.rendered });
    })().catch(fail);
  });
  post({ type: M.ready });
})();`;

/**
 * 枠のページの見た目（地の色は画面から受ける。Word の部品の灰色の地・PowerPoint の部品の黒い地は消す。
 * PowerPoint の地は部品が style 属性で書くので !important で上書きする）
 */
const OFFICE_FRAME_STYLE = [
  "html,body{margin:0;background:var(--bg,#fff);}",
  "#root{box-sizing:border-box;min-height:100vh;padding:16px;}",
  "#root .docx-wrapper{background:transparent;padding:0;}",
  "#root .docx-wrapper>section.docx{margin-bottom:16px;}",
  "#root .pptx-preview-wrapper{background:transparent!important;}",
].join("");

/**
 * 枠のページの CSP。スクリプトは中のスクリプト（scriptHash: OFFICE_FRAME_SCRIPT の SHA-256 の base64。コアが求める）と、中で作った Blob（部品）だけ。
 * スタイルは部品が書く style（インライン）・画像・フォント（文書に埋め込んだもの）・音と動画は枠の中で作った blob: と data: だけで、外へは何も読めない
 */
export function officeFrameCsp(scriptHash: string): string {
  return isolatedFrameCsp({
    script: [`'sha256-${scriptHash}'`, "blob:"],
    style: ["'unsafe-inline'"],
    img: ["blob:", "data:"],
    font: ["blob:", "data:"],
    media: ["blob:", "data:"],
  });
}

/**
 * 枠のページの全体（スクリプトは描く先の #root のあと）。文書の中のリンクの宛先の名前を先に引かせない（DNS の先読みは CSP で止まらず、
 * 開いたことが外に漏れるため）
 */
export const OFFICE_FRAME_HTML = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="x-dns-prefetch-control" content="off"><style>${OFFICE_FRAME_STYLE}</style></head><body><div id="root"></div><script>${OFFICE_FRAME_SCRIPT}</script></body></html>`;
