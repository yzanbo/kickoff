import { CodeXml, Eye, Maximize2, StickyNote, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { VISUAL_KIND_LABELS, type ChatVisual } from "@shared/visuals/aiVisual";
import { open } from "@/foundation/ui/navigation/open";
import { useOpenScope } from "@/foundation/ui/navigation/openScope";
import { CopyButton } from "@/foundation/ui/kit/CopyButton";
import { HighlightedCode } from "@/foundation/ui/kit/HighlightedCode";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { ImageViewer } from "@/foundation/ui/kit/imageViewer/ImageViewer";
import { LazyDetails } from "@/foundation/ui/kit/LazyDetails";
import { MermaidDiagram } from "@/foundation/ui/markdown/mermaid/MermaidDiagram";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { useOptionalChatScreen, turnsApi } from "@/features/chat/ui";
import { useNearViewport } from "@/foundation/ui/hooks/useNearViewport";
import { frameHeightKey, rememberedFrameHeight, rememberFrameHeight, useFrameSlot } from "./frameSlots";
import { VisualFrame } from "./VisualFrame";

/** 図の高さの上限（画面の高さに対する割合。超えたら枠の中でスクロール） */
const MAX_HEIGHT_RATIO = 0.8;
/** 枠を置くまでの高さ（前に描いたときの高さがなければ。中身が届くまでの枠の高さと同じ） */
const FRAME_WAIT_HEIGHT = 160;

/** ソースの色付けの言語 */
export const SOURCE_LANG = { svg: "xml", html: "html", mermaid: undefined } as const;

/** 描けなかったときの理由とソース（ソースは開いて見る） */
export function VisualError({
  text,
  source,
}: {
  text: string;
  source: { code: string; lang: string | undefined; truncated?: true } | null;
}) {
  return (
    <div className="visual-card-error">
      <div className="visual-card-error-text">
        <TriangleAlert size={14} aria-hidden />
        <span>{text}</span>
      </div>
      {source && (
        // ソース（と色付け）は、初めて開いたときに作る
        <LazyDetails className="visual-card-error-source" summary={<summary>ソース</summary>}>
          {() => (
            <>
              {source.truncated && <div className="visual-card-note">長いソースの先頭のみ保存しました</div>}
              <pre className="visual-card-source">
                <code>
                  <HighlightedCode code={source.code} lang={source.lang} />
                </code>
              </pre>
            </>
          )}
        </LazyDetails>
      )}
    </div>
  );
}

/** 図のカード（上の図の見出し: 題名・種類・ソース・コピー・全画面・ノートに保存） */
export function VisualCard({ visual }: { visual: ChatVisual }) {
  const screen = useOptionalChatScreen();
  const scope = useOpenScope();
  const [showSource, setShowSource] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const title = visual.title ?? "図";
  // 閉じた枠に描く種類（Mermaid はアプリの中で描く）
  const frameKind = visual.kind === "mermaid" ? null : visual.kind;
  const framed = frameKind !== null;
  // 枠は画面の手前まで来て、同時に読み込む数に空きができてから置く（それまでは前に描いたときの高さ・なければ 160px の枠）
  const [nearRef, near] = useNearViewport<HTMLDivElement>({ enabled: framed });
  const [slot, releaseSlot] = useFrameSlot(framed && near);
  const maxHeight = Math.round(window.innerHeight * MAX_HEIGHT_RATIO);
  const heightKey = frameHeightKey(visual.id, visual.code);
  const boxHeight = rememberedFrameHeight(heightKey);
  // 中を触った図（押した・入力した）は、流れの仮想スクロールで行を外さない（読み直すと中で選んだ・動かした状態が消えるため）。触っていない図は外し、戻ったら読み直す
  const [touched, setTouched] = useState(false);
  // 中身が変わったら（描き直した）、前の中身の失敗は消す
  const shownError = error?.code === visual.code ? error.message : null;
  const onError = (message: string) => setError({ code: visual.code, message });
  // 利用者が図の中のボタンを押したときだけ届く。作業していなければすぐ送り、作業中なら送信待ちに入れる（いまの作業に割り込まない）
  const onPrompt = screen ? (text: string) => void turnsApi.sendMessage(screen.chatId, { text, options: {}, attachments: [], when: "later" }).catch(reportFailure("図から送れませんでした")) : undefined;
  const save = () => {
    if (!screen) return;
    // ノートの名前の決まりと保存は notes が持つ（行き先 noteFromVisual）
    open({ kind: "noteFromVisual", projectId: screen.projectId, visual, scope, onError: (message) => setError({ code: visual.code, message: `ノートに保存できませんでした: ${message}` }) }, { fromChatId: screen.chatId });
  };
  return (
    <div className="visual-card" data-keep-row={touched ? "" : undefined}>
      <div className="visual-card-head">
        <span className={visual.title ? "visual-card-title" : "visual-card-title visual-card-title-default"}>{title}</span>
        <span className="visual-card-kind tag" data-look="outline">
          {VISUAL_KIND_LABELS[visual.kind]}
        </span>
        {visual.updatedBy.length > 0 && <span className="visual-card-note">描き直し {visual.updatedBy.length} 回</span>}
        <span className="visual-card-tools">
          {framed && <IconButton size="sm" icon={showSource ? Eye : CodeXml} label={showSource ? "図を表示" : "ソースを表示"} iconSize={14} onClick={() => setShowSource(!showSource)} />}
          <CopyButton size="sm" text={visual.code} label="ソースをコピー" iconSize={14} />
          {framed && !showSource && <IconButton size="sm" icon={Maximize2} label="全画面で表示" iconSize={14} onClick={() => setFullscreen(true)} />}
          {screen && <IconButton size="sm" icon={StickyNote} label={visual.kind === "mermaid" ? "ノートに保存（Markdown）" : "ノートに保存（HTML。スクリプトは動きません）"} iconSize={14} onClick={save} />}
        </span>
      </div>
      {frameKind === null ? (
        <MermaidDiagram code={visual.code} onError={onError} />
      ) : showSource ? (
        <pre className="visual-card-source">
          <code>
            <HighlightedCode code={visual.code} lang={SOURCE_LANG[visual.kind]} />
          </code>
        </pre>
      ) : !slot ? (
        <div ref={nearRef} className="visual-frame-wait" style={{ height: Math.min(boxHeight ?? FRAME_WAIT_HEIGHT, maxHeight) }} aria-busy />
      ) : (
        <VisualFrame
          kind={frameKind}
          code={visual.code}
          title={title}
          maxHeight={maxHeight}
          initialHeight={boxHeight}
          onError={onError}
          onPrompt={onPrompt}
          onHeight={(h) => rememberFrameHeight(heightKey, h)}
          onReady={releaseSlot}
          onTouch={() => setTouched(true)}
        />
      )}
      {/* Mermaid は描けないとき自分でソースを出すので、理由だけを添える */}
      {shownError && <VisualError text={shownError} source={framed ? { code: visual.code, lang: SOURCE_LANG[visual.kind] } : null} />}
      {fullscreen && frameKind !== null && (
        <ImageViewer name={title} onClose={() => setFullscreen(false)}>
          <div className="visual-fullscreen">
            <VisualFrame kind={frameKind} code={visual.code} title={title} fill onPrompt={onPrompt} />
          </div>
        </ImageViewer>
      )}
    </div>
  );
}
