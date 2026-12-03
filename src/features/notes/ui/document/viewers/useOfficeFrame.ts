import { OFFICE_FRAME_MESSAGES, type OfficeFrameKind } from "@shared/notes/officeFrame";
import { useRenderFrame, type RenderFramePayload } from "@/foundation/ui/hooks/useRenderFrame";
import { officeTooLarge, type OfficeViewState } from "./noteOfficeModel";

/**
 * 描く部品のスクリプト（文字。読む順）。種類ごとに、開いたときに初めて読み込む（Vite が文字として別のファイルに分ける）。
 * docx-preview は JSZip を窓の名前で探すので先に読む。pptx-preview の UMD は JSZip・ECharts などを中に持つ
 */
const SCRIPT_LOADERS: Record<OfficeFrameKind, () => Promise<string[]>> = {
  docx: () => Promise.all([import("jszip/dist/jszip.min.js?raw"), import("docx-preview/dist/docx-preview.min.js?raw")]).then((ms) => ms.map((m) => m.default)),
  pptx: () => import("pptx-preview/dist/pptx-preview.umd.js?raw").then((m) => [m.default]),
};

/** ファイル（コアがそのまま流す口）と部品のスクリプトを同時に読む。大きさは見出しで先に確かめ、超えたら中身を読まずに切る */
async function loadPayload(kind: OfficeFrameKind, url: string): Promise<RenderFramePayload<"tooLarge">> {
  const scripts = SCRIPT_LOADERS[kind]();
  // 大きすぎて使わないときも、未処理の失敗にしない
  scripts.catch(() => undefined);
  const controller = new AbortController();
  const res = await fetch(url, { signal: controller.signal });
  if (!res.ok) throw new Error(`ファイルを読めませんでした（${res.status}）`);
  if (officeTooLarge(res.headers.get("content-length"))) {
    controller.abort();
    return { declined: "tooLarge" };
  }
  const data = await res.arrayBuffer();
  if (officeTooLarge(null, data.byteLength)) return { declined: "tooLarge" };
  // ファイルの中身（ArrayBuffer）は写さずに渡す
  return { fields: { kind, scripts: await scripts, data }, transfer: [data] };
}

/** Word・PowerPoint を閉じた枠（コアの /office-frame）で描く様子と、枠に付ける口（描き方は土台の useRenderFrame） */
export function useOfficeFrame(kind: OfficeFrameKind, url: string) {
  const { frameRef, state, onLoad } = useRenderFrame(OFFICE_FRAME_MESSAGES, () => loadPayload(kind, url));
  const office: OfficeViewState = state.status === "declined" ? { status: "tooLarge" } : state;
  return { frameRef, state: office, onLoad };
}
