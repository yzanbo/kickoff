import { useEffect, useEffectEvent, useRef, useState } from "react";
import { errorMessage } from "@shared/foundation/errors";
import { OFFICE_FRAME_MESSAGES, officeFrameReply, type OfficeFrameKind } from "@shared/notes/officeFrame";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { officeTooLarge, type OfficeViewState } from "./noteOfficeModel";

/** 枠を読み込んでから描き終わるまでの上限（超えたら描けなかったとして、クイックルックへ案内する。固まった部品で欄を止めない） */
const RENDER_TIMEOUT_MS = 60_000;

/**
 * 描く部品のスクリプト（文字。読む順）。種類ごとに、開いたときに初めて読み込む（Vite が文字として別のファイルに分ける）。
 * docx-preview は JSZip を窓の名前で探すので先に読む。pptx-preview の UMD は JSZip・ECharts などを中に持つ
 */
const SCRIPT_LOADERS: Record<OfficeFrameKind, () => Promise<string[]>> = {
  docx: () => Promise.all([import("jszip/dist/jszip.min.js?raw"), import("docx-preview/dist/docx-preview.min.js?raw")]).then((ms) => ms.map((m) => m.default)),
  pptx: () => import("pptx-preview/dist/pptx-preview.umd.js?raw").then((m) => [m.default]),
};

/** 枠に渡す中身（大きすぎれば tooLarge） */
type Payload = { scripts: string[]; data: ArrayBuffer } | "tooLarge";

/** ファイル（コアがそのまま流す口）と部品のスクリプトを同時に読む。大きさは見出しで先に確かめ、超えたら中身を読まずに切る */
async function loadPayload(kind: OfficeFrameKind, url: string): Promise<Payload> {
  const scripts = SCRIPT_LOADERS[kind]();
  // 大きすぎて使わないときも、未処理の失敗にしない
  scripts.catch(() => undefined);
  const controller = new AbortController();
  const res = await fetch(url, { signal: controller.signal });
  if (!res.ok) throw new Error(`ファイルを読めませんでした（${res.status}）`);
  if (officeTooLarge(res.headers.get("content-length"))) {
    controller.abort();
    return "tooLarge";
  }
  const data = await res.arrayBuffer();
  if (officeTooLarge(null, data.byteLength)) return "tooLarge";
  return { scripts: await scripts, data };
}

/** 枠の中の地の色（画面のテーマの地。読めなければ枠の既定の白） */
const frameBackground = (): string | null => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || null;

/**
 * Word・PowerPoint を閉じた枠（コアの /office-frame。sandbox="allow-scripts" だけ）で描く様子と、枠に付ける口（ref と onLoad）。
 * 枠が読み込まれたら、ファイルの中身（ArrayBuffer は写さずに渡す）と部品のスクリプトを postMessage で渡し、描けた・描けなかったを受ける
 * （送り主がこの枠の窓で、決まった形の知らせだけ。中身は信頼しない）。1 つの枠で描くのは 1 回だけで、版が変わったら呼ぶ側が key で作り直す。
 * 裏のタブ（Activity の hidden）では知らせの購読が外れるので、表に戻ったら、まだ渡していなければ渡し、渡していれば結果を送り直させる（status）
 */
export function useOfficeFrame(kind: OfficeFrameKind, url: string) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<OfficeViewState>({ status: "loading" });
  // 渡す中身は初めて表に出たときに 1 回だけ読み始める（表に戻るたびに effect が流れ直しても読み直さない）
  const payload = useRef<Promise<Payload> | null>(null);
  // 枠のページを読み込んだ（ready の知らせか load。裏で読み込んで知らせを受けられなくても load で分かる）・中身を渡した
  const ready = useRef(false);
  const delivered = useRef(false);

  const deliver = () => {
    const frame = frameRef.current;
    if (!frame || !ready.current || delivered.current || !payload.current) return;
    delivered.current = true;
    payload.current.then(
      (p) => {
        if (p === "tooLarge") return setState({ status: "tooLarge" });
        frame.contentWindow?.postMessage({ type: OFFICE_FRAME_MESSAGES.render, kind, scripts: p.scripts, data: p.data, background: frameBackground() }, "*", [p.data]);
      },
      (err: unknown) => setState({ status: "failed", message: errorMessage(err) }),
    );
  };
  const onLoad = () => {
    ready.current = true;
    deliver();
  };

  useWindowEvent("message", (e) => {
    const frame = frameRef.current;
    if (!frame || e.source === null || e.source !== frame.contentWindow) return;
    const reply = officeFrameReply(e.data);
    if (!reply) return;
    if (reply.type === "ready") onLoad();
    else if (reply.type === "rendered") setState({ status: "rendered" });
    else setState({ status: "failed", message: reply.message });
  });

  const resume = useEffectEvent(() => {
    if (!payload.current) {
      payload.current = loadPayload(kind, url);
      // 枠の読み込みより先に失敗しても未処理の失敗にしない（渡すときに deliver が受けて案内に替える）
      payload.current.catch(() => undefined);
    }
    if (delivered.current) frameRef.current?.contentWindow?.postMessage({ type: OFFICE_FRAME_MESSAGES.status }, "*");
    else deliver();
  });
  // 描いたとき・表に戻して購読し直したときだけ
  useEffect(() => {
    resume();
  }, []);

  const loading = state.status === "loading";
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setState((s) => (s.status === "loading" ? { status: "failed", message: "時間内に表示できませんでした" } : s)), RENDER_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [loading]);

  return { frameRef, state, onLoad };
}
