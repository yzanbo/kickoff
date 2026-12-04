// 1 つのファイルを閉じた枠で 1 回だけ描くページ（ノートの Word・PowerPoint・draw.io の図）の、画面とのやり取りの形と、ページの共通の部分。
// 描く部品は中身を innerHTML で書く所があり、細工したファイルでスクリプト・外への読み込みを入れられる恐れがある。
// Kickoff の画面の文書で描くと画面の DOM・Cookie の付く /api に触れられるので、画面とは別の出どころ（sandbox="allow-scripts"・allow-same-origin なし）の枠で描く。
// ページは外へ一切通信できない CSP（画像・フォント・音と動画は枠の中で作った blob: と data: だけ）で、インラインのイベントの属性も動かない。
// 部品のスクリプトとファイルの中身は画面が postMessage で渡し、スクリプトは枠の中で Blob にして読む（Mermaid の枠と同じ。mermaidFrame.ts）。
// 種類ごとに違うのは、頼みの形の確かめ（accept）と描き方（render）だけ（renderFrameScript の body）

import { isolatedFrameCsp } from "./isolatedFrame";

/** 枠と画面のやり取りの種類（postMessage の type。枠ごとに頭の名前を変える） */
export interface RenderFrameMessages {
  /** 枠のページを読み込んだ（中 → 外） */
  ready: string;
  /** 描く（外 → 中。scripts（部品のスクリプトの文字。読む順）・background（地の色）と種類ごとの中身。1 つの枠で 1 回だけ） */
  render: string;
  /** 結果を送り直させる（外 → 中。裏のタブで知らせを受けられなかったとき。まだ描いている途中なら、描き終えたときに送る） */
  status: string;
  /** 描けた（中 → 外） */
  rendered: string;
  /** 描けなかった（中 → 外。message に理由） */
  failed: string;
}

/** 枠の名前からやり取りの種類を作る（kickoff-<名前>-ready など。ほかの枠の知らせと取り違えない） */
export const renderFrameMessages = (name: string): RenderFrameMessages => ({
  ready: `kickoff-${name}-ready`,
  render: `kickoff-${name}-render`,
  status: `kickoff-${name}-status`,
  rendered: `kickoff-${name}-rendered`,
  failed: `kickoff-${name}-failed`,
});

/** 枠から受ける知らせ（形を確かめたもの） */
export type RenderFrameReply = { type: "ready" } | { type: "rendered" } | { type: "failed"; message: string };

/** 理由の文の長さの上限（枠の中から長い文を送らせない） */
const MESSAGE_MAX = 500;

/** 枠から届いた postMessage の中身を、決まった形のときだけ読む（送り主のウィンドウの確かめは受ける側。ほかの形・余計な型は null。中身は信頼しない） */
export function renderFrameReply(messages: RenderFrameMessages, data: unknown): RenderFrameReply | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  switch (d.type) {
    case messages.ready:
      return { type: "ready" };
    case messages.rendered:
      return { type: "rendered" };
    case messages.failed:
      return typeof d.message === "string" ? { type: "failed", message: d.message.slice(0, MESSAGE_MAX) } : null;
    default:
      return null;
  }
}

/**
 * 枠のページの中のスクリプト（ページに 1 つだけの書いたままのスクリプト。CSP はこの文字のハッシュだけを許す）。
 * 外の画面（parent）からの決まった形の頼みだけを 1 回受け、部品のスクリプトを Blob にして順に読み、描いて結果を返す。
 * 描くのは枠に幅が付いてから（裏のタブの中で読み込まれると幅が 0 で、ページ・図の幅を測れないため）。
 * リンクはどこへも移らせない（枠の外へ出る道にしない。文書の中の # だけはその場所へ送る）。
 * body は種類ごとの部分（JS の文字）で、accept(d)（scripts のほかの中身の形を確かめる）と async な render(d)（#root に描く）を定義する。
 * body からは root（描く先）・PAD（まわりの余白）・fit（枠の幅が変わったときに呼ぶ関数。描いたあとに入れ替える）を使える
 */
export function renderFrameScript(messages: RenderFrameMessages, body: string): string {
  return `(() => {
  const M = ${JSON.stringify(messages)};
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
  new ResizeObserver(() => fit()).observe(root);
  const sized = () => new Promise((resolve) => {
    if (root.clientWidth > 0) return resolve();
    const ro = new ResizeObserver(() => { if (root.clientWidth > 0) { ro.disconnect(); resolve(); } });
    ro.observe(root);
  });
${body}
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
    if (!Array.isArray(d.scripts) || !d.scripts.every((s) => typeof s === "string") || !accept(d)) return;
    started = true;
    if (typeof d.background === "string" && CSS.supports("background-color", d.background)) document.documentElement.style.setProperty("--bg", d.background);
    (async () => {
      for (const s of d.scripts) await load(s);
      await sized();
      await render(d);
      settle({ type: M.rendered });
    })().catch(fail);
  });
  post({ type: M.ready });
})();`;
}

/**
 * 枠のページの CSP。スクリプトは中のスクリプト（scriptHash: renderFrameScript の文字の SHA-256 の base64。コアが求める）と、中で作った Blob（部品）だけ。
 * スタイルは部品が書く style（インライン）・画像・フォント（文書に埋め込んだもの）・音と動画は枠の中で作った blob: と data: だけで、外へは何も読めない
 */
export function renderFrameCsp(scriptHash: string): string {
  return isolatedFrameCsp({
    script: [`'sha256-${scriptHash}'`, "blob:"],
    style: ["'unsafe-inline'"],
    img: ["blob:", "data:"],
    font: ["blob:", "data:"],
    media: ["blob:", "data:"],
  });
}

/**
 * 枠のページの全体（見た目 style と、描く先の #root のあとに中のスクリプト）。文書の中のリンクの宛先の名前を先に引かせない
 * （DNS の先読みは CSP で止まらず、開いたことが外に漏れるため）
 */
export const renderFrameHtml = (style: string, script: string): string =>
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="x-dns-prefetch-control" content="off"><style>${style}</style></head><body><div id="root"></div><script>${script}</script></body></html>`;
