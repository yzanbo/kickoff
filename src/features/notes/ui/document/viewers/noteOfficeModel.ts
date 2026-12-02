// Word・PowerPoint を閉じた枠で描くときの決まり（大きさの上限・描けなかったときの案内の文。純粋な関数）
import type { OfficeFrameKind } from "@shared/notes/officeFrame";

/**
 * 枠の中で描くファイルの大きさの上限（バイト）。部品はファイルを丸ごとメモリに載せて全ページ・全スライドを一度に描くので、
 * これを超えるものは描かずにクイックルック・既定のアプリへ案内する（画面を固めない・メモリを食わない）
 */
export const OFFICE_RENDER_MAX_BYTES = 50 * 1024 * 1024;

/** 種類の呼び名（案内の文の主語） */
const OFFICE_LABELS: Record<OfficeFrameKind, string> = { docx: "Word の文書", pptx: "PowerPoint の資料" };

/** 枠で描く様子: loading = 読み込み・描いている途中 / rendered = 描けた / failed = 描けなかった / tooLarge = 大きすぎて描かない */
export type OfficeViewState = { status: "loading" } | { status: "rendered" } | { status: "failed"; message: string } | { status: "tooLarge" };

/** 応答の大きさ（Content-Length。なければ読んだ中身の大きさ）が上限を超えるか。読めない見出しは中身を読んでから確かめる（超えるとはみなさない） */
export function officeTooLarge(contentLength: string | null, bytes?: number): boolean {
  const length = contentLength === null || contentLength.trim() === "" ? Number.NaN : Number(contentLength);
  if (Number.isFinite(length) && length > OFFICE_RENDER_MAX_BYTES) return true;
  return bytes !== undefined && bytes > OFFICE_RENDER_MAX_BYTES;
}

/** 描かなかった・描けなかったときの案内の文（クイックルック・既定のアプリへ。failed は理由を添える） */
export function officeHandOffMessage(kind: OfficeFrameKind, state: Extract<OfficeViewState, { status: "failed" | "tooLarge" }>): string {
  const label = OFFICE_LABELS[kind];
  const next = "クイックルックで見るか、既定のアプリで開いてください。";
  if (state.status === "tooLarge") return `${label}が大きすぎる（${OFFICE_RENDER_MAX_BYTES / 1024 / 1024} MB を超える）ので、ここでは表示しません。${next}`;
  return `${label}をここでは表示できませんでした（${state.message}）。${next}`;
}
