import { useEffect, useEffectEvent, useRef, useState } from "react";
import { errorMessage } from "@shared/foundation/errors";
import { renderFrameReply, type RenderFrameMessages } from "@shared/foundation/renderFrame";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";

/** 枠を読み込んでから描き終わるまでの上限（超えたら描けなかったとする。固まった部品で欄を止めない） */
const RENDER_TIMEOUT_MS = 60_000;

/** 枠で描く様子: loading = 読み込み・描いている途中 / rendered = 描けた / failed = 描けなかった / declined = 渡す前に描かないと決めた（reason。大きすぎるなど） */
export type RenderFrameState<R extends string = never> =
  | { status: "loading" }
  | { status: "rendered" }
  | { status: "failed"; message: string }
  | { status: "declined"; reason: R };

/** 枠に渡す中身（render の頼みに足す項目と、写さずに渡す物）か、描かない理由 */
export type RenderFramePayload<R extends string = never> = { fields: Record<string, unknown>; transfer?: Transferable[] } | { declined: R };

/** 枠の中の地の色（画面のテーマの地。読めなければ枠の既定の白） */
const frameBackground = (): string | null => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || null;

/**
 * 1 つのファイルを閉じた枠（@shared/foundation/renderFrame.ts のページ。sandbox="allow-scripts" だけ）で 1 回だけ描く様子と、枠に付ける props（ref と onLoad）。
 * 渡す中身（load。部品のスクリプトとファイルの中身）は初めて表に出たときに 1 回だけ読み始め、枠が読み込まれたら postMessage で渡し、描けた・描けなかったを受ける
 * （送り主がこの枠のウィンドウで、決まった形の知らせだけ。中身は信頼しない）。1 つの枠で描くのは 1 回だけで、中身が変わったら呼ぶ側が key で作り直す。
 * 裏のタブ（Activity の hidden）では知らせの購読が外れるので、表に戻ったら、まだ渡していなければ渡し、渡していれば結果を送り直させる（status）
 */
export function useRenderFrame<R extends string = never>(messages: RenderFrameMessages, load: () => Promise<RenderFramePayload<R>>) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<RenderFrameState<R>>({ status: "loading" });
  // 渡す中身は初めて表に出たときに 1 回だけ読み始める（表に戻るたびに effect が流れ直しても読み直さない）
  const payload = useRef<Promise<RenderFramePayload<R>> | null>(null);
  // 枠のページを読み込んだ（ready の知らせか load。裏で読み込んで知らせを受けられなくても load で分かる）・中身を渡した
  const ready = useRef(false);
  const delivered = useRef(false);

  const deliver = () => {
    const frame = frameRef.current;
    if (!frame || !ready.current || delivered.current || !payload.current) return;
    delivered.current = true;
    payload.current.then(
      (p) => {
        if ("declined" in p) return setState({ status: "declined", reason: p.declined });
        frame.contentWindow?.postMessage({ ...p.fields, type: messages.render, background: frameBackground() }, "*", p.transfer ?? []);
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
    const reply = renderFrameReply(messages, e.data);
    if (!reply) return;
    if (reply.type === "ready") onLoad();
    else if (reply.type === "rendered") setState({ status: "rendered" });
    else setState({ status: "failed", message: reply.message });
  });

  const resume = useEffectEvent(() => {
    if (!payload.current) {
      payload.current = load();
      // 枠の読み込みより先に失敗しても未処理の失敗にしない（渡すときに deliver が受けて案内に替える）
      payload.current.catch(() => undefined);
    }
    if (delivered.current) frameRef.current?.contentWindow?.postMessage({ type: messages.status }, "*");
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
