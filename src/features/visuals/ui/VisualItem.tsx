import "./VisualItem.css";
import { RotateCcw } from "lucide-react";
import { memo, type MouseEvent } from "react";
import type { ChatEventOf } from "@shared/chat/chatEvent";
import { AI_UPDATE_VISUAL_TOOL, visualFailedText, visualUpdatedText } from "@shared/visuals/aiVisual";
import { Markdown } from "@/foundation/ui/markdown/Markdown";
import { useOptionalSubagentNav, useOptionalTimelineNav, type ToolCall } from "@/features/chat/ui";
import { SOURCE_LANG, VisualCard, VisualError } from "./VisualCard";
import { useVisuals } from "./visualsContext";

const titleOf = (input: unknown) => {
  const title = (input as { title?: unknown } | null)?.title;
  return typeof title === "string" && title.trim() ? title.trim() : null;
};

/** 呼び出しの入力の中身と種類（失敗したときにソースを見せる） */
const sourceOf = (input: unknown) => {
  const { code, kind } = (input as { code?: unknown; kind?: unknown } | null) ?? {};
  return typeof code === "string" && code ? { code, lang: kind === "svg" || kind === "html" ? SOURCE_LANG[kind] : undefined } : null;
};

interface VisualItemProps {
  call?: ToolCall;
  visual?: ChatEventOf<"visual">;
  unknownOwner?: true;
  live?: boolean;
}

/**
 * 流れの中の図の項目（コア記録の visual または過去互換の show_visual / update_visual）。
 * 描いた位置に前の文（lead）といちばん新しい中身の図を出し、描き直しの位置には 1 行だけ（押すと元の図へ移る）を出す。
 * 中身を書き終えるまでは「図を描いています…」、失敗は理由、呼び出し元が最後まで不明だった図は「描いた AI は不明」を添える
 */
function VisualItem({ call, visual, unknownOwner, live = true }: VisualItemProps) {
  const visuals = useVisuals();
  const toolIds = call ? [call.use.id, ...(call.result ? [call.result.id] : [])].join(",") : undefined;

  if (visual) {
    const d = visual.data;
    if (d.action === "error") {
      const source = d.code ? { code: d.code, lang: d.kind === "svg" || d.kind === "html" ? SOURCE_LANG[d.kind] : undefined, truncated: d.code_truncated } : null;
      return <VisualFailed id={`ev-${visual.id}`} toolIds={toolIds} text={visualFailedText(d.tool, d.error)} source={source} unknownOwner={unknownOwner} />;
    }
    if (d.action === "update") {
      const resolvedTitle = visuals.byId.get(d.visual_id)?.title ?? d.title ?? null;
      return (
        <UpdatedRow
          id={`ev-${visual.id}`}
          toolIds={toolIds}
          title={resolvedTitle}
          target={visuals.shownEvent.get(d.visual_id)}
          targetParent={visuals.shownParent.get(d.visual_id)}
          unknownOwner={unknownOwner}
        />
      );
    }
    const resolved = visuals.byId.get(d.visual_id);
    if (!resolved) return null;
    return (
      <div className="visual-block" id={`ev-${visual.id}`} data-tool-ids={toolIds} data-no-find={d.parent ? "" : undefined}>
        {resolved.lead && <VisualLead text={resolved.lead} />}
        <VisualCard visual={resolved} />
        {unknownOwner && <div className="visual-unknown-owner">描いた AI は不明</div>}
      </div>
    );
  }

  if (!call) return null;
  const { use, result } = call;
  const update = use.data.name === AI_UPDATE_VISUAL_TOOL;
  if (!result) {
    if (!live) return <VisualNote text={update ? "図の描き直しを中断しました" : "図の描画を中断しました"} />;
    return update ? <VisualNote busy text="図を描き直しています…" /> : <VisualPending title={titleOf(use.data.input)} />;
  }
  if (result.data.is_error) {
    return <VisualFailed id={`ev-${use.id}`} toolIds={toolIds} text={visualFailedText(update ? "update" : "show", result.data.content)} source={sourceOf(use.data.input)} />;
  }
  const id = visuals.byCall.get(use.data.id);
  const resolved = id !== undefined ? visuals.byId.get(id) : undefined;
  if (!resolved) return null;
  if (update) {
    return <UpdatedRow id={`ev-${use.id}`} toolIds={toolIds} title={resolved.title} target={visuals.shownEvent.get(resolved.id)} targetParent={visuals.shownParent.get(resolved.id)} />;
  }
  return (
    <div className="visual-block" id={`ev-${use.id}`} data-tool-ids={toolIds} data-no-find="">
      {resolved.lead && <VisualLead text={resolved.lead} />}
      <VisualCard visual={resolved} />
    </div>
  );
}

export const MemoVisualItem = memo(
  VisualItem,
  (a, b) => a.call?.use === b.call?.use && a.call?.result === b.call?.result && a.visual === b.visual && a.unknownOwner === b.unknownOwner && a.live === b.live,
);

/** 図の前の文（返答の文と同じ見た目で、図のすぐ上に出す。右クリックから「図の説明全体をコピー」「子チャットで聞く」対象にする） */
function VisualLead({ text }: { text: string }) {
  return (
    <div className="visual-lead" data-quote-text={text} data-quote-noun="図の説明" data-quote-rich="">
      <Markdown>{text}</Markdown>
    </div>
  );
}

/** 描き直している途中・中断時の 1 行（図は元の位置で描き直す） */
function VisualNote({ text, busy = false }: { text: string; busy?: boolean }) {
  return (
    <div className="visual-note" aria-busy={busy || undefined}>
      {busy && <span className="spinner" aria-hidden />}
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
        <span className="visual-card-title visual-card-title-default">{title ?? "図"}</span>
      </div>
      <div className="visual-pending-body">
        <span className="spinner" aria-hidden />
        <span>図を描いています…</span>
      </div>
    </div>
  );
}

/** 呼び出しが断られたとき（中身の誤り・上限・違う種類など）の枠 */
function VisualFailed({
  id,
  toolIds,
  text,
  source,
  unknownOwner,
}: {
  id: string;
  toolIds?: string;
  text: string;
  source: { code: string; lang: string | undefined; truncated?: true } | null;
  unknownOwner?: true;
}) {
  return (
    <div className="visual-card visual-failed" id={id} data-tool-ids={toolIds}>
      <VisualError text={text} source={source} />
      {unknownOwner && <div className="visual-unknown-owner visual-failed-unknown-owner">描いた AI は不明</div>}
    </div>
  );
}

/** 描き直した位置の 1 行（押すと元の図へ移る。サブエージェント内の図ならサブエージェント詳細欄・カードへ移る） */
function UpdatedRow({
  id,
  toolIds,
  title,
  target,
  targetParent,
  unknownOwner,
}: {
  id: string;
  toolIds?: string;
  title: string | null;
  target: number | undefined;
  targetParent?: string;
  unknownOwner?: true;
}) {
  const timeline = useOptionalTimelineNav();
  const subagents = useOptionalSubagentNav();
  const label = visualUpdatedText(title);
  const canJump = target !== undefined && (targetParent !== undefined ? subagents !== null || timeline !== null : timeline !== null);
  const onJump = (e: MouseEvent<HTMLButtonElement>) => {
    if (target === undefined) return;
    // サブエージェント詳細・カード内の押下時は、まず同じスクロール領域の中の元の図へ移る
    const localRoot = e.currentTarget.closest<HTMLElement>(".subagent-screen-scroll, .subagent-window-scroll");
    const localTarget = localRoot?.querySelector<HTMLElement>(`#ev-${target}`);
    if (localTarget) {
      localTarget.scrollIntoView({ block: "center" });
      return;
    }
    if (targetParent !== undefined && subagents) {
      subagents.open(targetParent, target);
      return;
    }
    timeline?.jumpTo(target);
  };
  return (
    <div className="visual-note" id={id} data-tool-ids={toolIds}>
      <RotateCcw size={14} aria-hidden />
      {canJump ? (
        <button type="button" className="link-button hover-bg" onClick={onJump} title="元の図へ移る">
          {label}
        </button>
      ) : (
        <span>{label}</span>
      )}
      {unknownOwner && <span className="visual-unknown-owner">（描いた AI は不明）</span>}
    </div>
  );
}
