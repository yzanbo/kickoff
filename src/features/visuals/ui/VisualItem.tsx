import "./VisualItem.css";
import { CodeXml, Eye, Maximize2, RotateCcw, StickyNote, TriangleAlert } from "lucide-react";
import { memo, useState } from "react";
import { AI_UPDATE_VISUAL_TOOL, VISUAL_KIND_LABELS, type ChatVisual } from "@shared/visuals/aiVisual";
import { open } from "@/foundation/ui/navigation/open";
import { CopyButton } from "@/foundation/ui/kit/CopyButton";
import { HighlightedCode } from "@/foundation/ui/kit/HighlightedCode";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { ImageViewer } from "@/foundation/ui/kit/imageViewer/ImageViewer";
import { LazyDetails } from "@/foundation/ui/kit/LazyDetails";
import { Markdown } from "@/foundation/ui/markdown/Markdown";
import { MermaidDiagram } from "@/foundation/ui/markdown/mermaid/MermaidDiagram";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { useOptionalChatScreen, useOptionalTimelineNav, turnsApi } from "@/features/chat/ui";
import type { ToolCall } from "@/features/chat/ui";
import { useNearViewport } from "@/foundation/ui/hooks/useNearViewport";
import { frameHeightKey, rememberedFrameHeight, rememberFrameHeight, useFrameSlot } from "./frameSlots";
import { VisualFrame } from "./VisualFrame";
import { useVisuals } from "./visualsContext";

/** 図の高さの上限（画面の高さに対する割合。超えたら枠の中でスクロール） */
const MAX_HEIGHT_RATIO = 0.8;
/** 枠を置くまでの高さ（前に描いたときの高さがなければ。中身が届くまでの枠の高さと同じ） */
const FRAME_WAIT_HEIGHT = 160;

/** ソースの色付けの言語 */
const SOURCE_LANG = { svg: "xml", html: "html", mermaid: undefined } as const;

const titleOf = (input: unknown) => {
  const title = (input as { title?: unknown } | null)?.title;
  return typeof title === "string" && title.trim() ? title.trim() : null;
};

/** 呼び出しの入力の中身と種類（失敗したときにソースを見せる） */
const sourceOf = (input: unknown) => {
  const { code, kind } = (input as { code?: unknown; kind?: unknown } | null) ?? {};
  return typeof code === "string" && code ? { code, lang: kind === "svg" || kind === "html" ? SOURCE_LANG[kind] : undefined } : null;
};

/**
 * 流れの中の図の項目（AI の show_visual / update_visual）。描いた呼び出しの位置に、図の前の文（lead）といちばん新しい中身の図を出す。
 * 描き直しの呼び出しの位置には 1 行だけ（押すと元の図へ移る）。中身を書き終えるまでは「図を描いています…」、失敗は理由
 */
function VisualItem({ call }: { call: ToolCall }) {
  const visuals = useVisuals();
  const { use, result } = call;
  const update = use.data.name === AI_UPDATE_VISUAL_TOOL;
  if (!result) return update ? <VisualNote busy text="図を描き直しています…" /> : <VisualPending title={titleOf(use.data.input)} />;
  if (result.data.is_error) return <VisualFailed text={`${update ? "図を描き直せませんでした" : "図を描けませんでした"}: ${result.data.content}`} source={sourceOf(use.data.input)} />;
  const id = visuals.byCall.get(use.data.id);
  const visual = id !== undefined ? visuals.byId.get(id) : undefined;
  if (!visual) return null;
  if (update) return <UpdatedRow visual={visual} />;
  return (
    <div className="visual-block" id={`ev-${use.id}`}>
      {visual.lead && <VisualLead text={visual.lead} />}
      <VisualCard visual={visual} />
    </div>
  );
}

export const MemoVisualItem = memo(VisualItem, (a, b) => a.call.use === b.call.use && a.call.result === b.call.result);

/** 図の前の文（返答の文と同じ見た目で、図のすぐ上に出す。右クリックから「図の説明全体をコピー」「子チャットで聞く」対象にする） */
function VisualLead({ text }: { text: string }) {
  return (
    <div className="visual-lead" data-quote-text={text} data-quote-noun="図の説明" data-quote-rich="">
      <Markdown>{text}</Markdown>
    </div>
  );
}

/** 描き直している途中の 1 行（図は元の位置で描き直す） */
function VisualNote({ text, busy = false }: { text: string; busy?: boolean }) {
  return (
    <div className="visual-note" aria-busy={busy}>
      <span className="spinner" aria-hidden />
      <span>{text}</span>
    </div>
  );
}

/**
 * 描いている途中の枠（中身を書き終えるまで。書きかけは描かない）。中身を書いている間（ChatLive.drawing_visual）は
 * 呼び出しの記録がまだないので、流れの終わり（TimelineEnd）にも同じ枠を出す
 */
export function VisualPending({ title = null }: { title?: string | null }) {
  return (
    <div className="visual-card visual-pending" aria-busy>
      <div className="visual-card-head">
        <span className="visual-card-title">{title ?? "図"}</span>
      </div>
      <div className="visual-pending-body">
        <span className="spinner" aria-hidden />
        <span>図を描いています…</span>
      </div>
    </div>
  );
}

/** 描けなかったときの理由とソース（ソースは開いて見る） */
function VisualError({ text, source }: { text: string; source: { code: string; lang: string | undefined } | null }) {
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
            <pre className="visual-card-source">
              <code>
                <HighlightedCode code={source.code} lang={source.lang} />
              </code>
            </pre>
          )}
        </LazyDetails>
      )}
    </div>
  );
}

/** 呼び出しが断られたとき（中身の誤り・上限・違う種類など）の枠 */
function VisualFailed({ text, source }: { text: string; source: { code: string; lang: string | undefined } | null }) {
  return (
    <div className="visual-card visual-failed">
      <VisualError text={text} source={source} />
    </div>
  );
}

/** 描き直した位置の 1 行（押すと元の図へ移る） */
function UpdatedRow({ visual }: { visual: ChatVisual }) {
  const timeline = useOptionalTimelineNav();
  const { shownEvent } = useVisuals();
  const target = shownEvent.get(visual.id);
  const name = visual.title ? `「${visual.title}」` : "図";
  return (
    <div className="visual-note">
      <RotateCcw size={14} aria-hidden />
      {timeline && target !== undefined ? (
        <button type="button" className="link-button hover-bg" onClick={() => timeline.jumpTo(target)} title="元の図へ移る">
          {name}を描き直しました
        </button>
      ) : (
        <span>{name}を描き直しました</span>
      )}
    </div>
  );
}

/** 図のカード（上の図の見出し: 題名・種類・ソース・コピー・全画面・ノートに保存） */
function VisualCard({ visual }: { visual: ChatVisual }) {
  const screen = useOptionalChatScreen();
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
    open({ kind: "noteFromVisual", projectId: screen.projectId, visual, onError: (message) => setError({ code: visual.code, message: `ノートに保存できませんでした: ${message}` }) }, { fromChatId: screen.chatId });
  };
  return (
    <div className="visual-card" data-keep-row={touched ? "" : undefined}>
      <div className="visual-card-head">
        <span className="visual-card-title">{title}</span>
        <span className="visual-card-kind tag" data-look="outline">{VISUAL_KIND_LABELS[visual.kind]}</span>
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
