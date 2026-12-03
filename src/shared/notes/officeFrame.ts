// Word・PowerPoint をノートの欄の中に描く閉じた枠のページ（コアが /office-frame で配る）。
// 描く部品（docx-preview・pptx-preview）は文書の中身を innerHTML で書く所があるので、画面とは別の出どころの閉じた枠で描く
// （守り・やり取り・ページの共通の部分は @shared/foundation/renderFrame.ts）。種類は描く関数の表（OFFICE_FRAME_BODY の renderers）に足していく

import { renderFrameHtml, renderFrameMessages, renderFrameScript } from "@shared/foundation/renderFrame";

/** 枠のページの場所（コアの認証の外。開発版は Vite がコアへ回す） */
export const OFFICE_FRAME_PATH = "/office-frame";

/** 枠の中で描ける種類（描く関数は OFFICE_FRAME_BODY の renderers） */
export const OFFICE_FRAME_KINDS = ["docx", "pptx"] as const;
export type OfficeFrameKind = (typeof OFFICE_FRAME_KINDS)[number];

/** 枠と画面のやり取りの種類（render の頼みに kind（種類）・data（ファイルの中身の ArrayBuffer）を足す） */
export const OFFICE_FRAME_MESSAGES = renderFrameMessages("office");

/**
 * 枠のページの中のスクリプトの、種類ごとの部分。頼みは知っている種類と枠の ArrayBuffer のときだけ受ける。
 * 描いた物は枠の幅に合わせて縮める（Word はページの幅を超えて広げない・PowerPoint は描いた幅から伸び縮み）
 */
const OFFICE_FRAME_BODY = `
  const KINDS = ${JSON.stringify(OFFICE_FRAME_KINDS)};
  const zoomTo = (el, natural, max) => () => {
    el.style.zoom = String(Math.max(0.1, Math.min(max, (root.clientWidth - PAD * 2) / natural)));
  };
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
  const accept = (d) => KINDS.includes(d.kind) && d.data instanceof ArrayBuffer;
  const render = (d) => renderers[d.kind](d.data);
`;

/** 枠のページの中のスクリプト（CSP はこの文字のハッシュだけを許す） */
export const OFFICE_FRAME_SCRIPT = renderFrameScript(OFFICE_FRAME_MESSAGES, OFFICE_FRAME_BODY);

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

/** 枠のページの全体（CSP はコアが renderFrameCsp で、OFFICE_FRAME_SCRIPT の SHA-256 を許す） */
export const OFFICE_FRAME_HTML = renderFrameHtml(OFFICE_FRAME_STYLE, OFFICE_FRAME_SCRIPT);
