import "./ActivityLine.css";
import { ChevronRight, MessageSquare, PanelRight } from "lucide-react";
import { memo, type MouseEvent } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { formatDuration, formatFullStamp, formatStamp } from "@/foundation/ui/lib/time";
import { callDuration } from "@/features/conversation/ui/tools/toolTimes";
import { toolText, Elapsed } from "@/features/chat/ui";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { agentTargetOf } from "./activityRows";
import type { ActivityRow } from "./activityRows";
import type { RailRow } from "./activityRails";
import { agentHueStyle } from "@/features/subagents/ui";

/** 線の 1 列の幅（px。CSS の .activity-rails の列と同じ） */
const RAIL_COL = 14;

interface LineProps {
  row: ActivityRow;
  rail: RailRow;
  /** 線の欄の列の数（すべての行で同じ幅にそろえる） */
  width: number;
  /** 持ち主の名前（メイン・サブエージェントの説明） */
  name: string;
  hues: ReadonlyMap<string, number>;
  rel: (s: string) => string;
  expanded: boolean;
  /** 強調している行（カードの「動きで見る」のサブエージェントと配下の行）と、そのうちいま移っている行 */
  highlighted: boolean;
  current: boolean;
  onToggle: (key: string) => void;
  /** 会話のその場所へ移る（eventId を渡せば、まとめたツールのうちのその 1 回へ） */
  onOpen: (row: ActivityRow, eventId?: number) => void;
  /** 右クリック（サブエージェントの行は、流れの中 / 右の欄のどちらで開くかを選ぶメニュー） */
  onMenu: (row: ActivityRow, e: MouseEvent, eventId?: number) => void;
  /**
   * 行の右端の 2 つのボタン（サブエージェントの行だけ。会話の流れの中で見る / 右の欄で開く）。右の欄を置けない画面では渡さない。
   * 行が多いので、マウスを乗せた行・ピントのある行にだけ出す（右クリックのメニューにも同じ操作）
   */
  onPick?: (row: ActivityRow, where: "inline" | "side") => void;
  /** 行の要素を仮想スクロールに知らせる（高さを測る。useRowWindow の measureRef） */
  rowRef?: (el: HTMLElement | null) => void | (() => void);
}

/**
 * 動きの 1 行: 時刻・線（メインの線から枝分かれするサブエージェントの線）・誰が・何を・かかった時間（実行中は回る印と経過）。
 * 押すと会話のその場所へ移る。いくつものツールをまとめた行は、左の矢印で 1 回ずつに広げる
 */
function ActivityLineView({ row, rail, width, name, hues, rel, expanded, highlighted, current, onToggle, onOpen, onMenu, onPick, rowRef }: LineProps) {
  const expandable = row.kind === "tools" && (row.tools?.length ?? 0) > 1;
  const pickable = onPick !== undefined && agentTargetOf(row) !== null;
  return (
    <div
      className={cx("activity-row", `kind-${row.kind}`, row.agent === null && "main", row.running && "running", row.failed && "failed", highlighted && "focused", current && "focus-current")}
      style={agentHueStyle(hueOf(hues, row.agent))}
      data-row-key={row.key}
      ref={rowRef}
    >
      <span className="activity-time" title={formatFullStamp(row.at)}>
        {formatStamp(row.at)}
      </span>
      <Rails rail={rail} width={width} hues={hues} />
      <div className="activity-body">
        <div className="activity-head">
          {expandable ? (
            <button type="button" className="activity-expand" aria-expanded={expanded} aria-label={expanded ? "まとめて表示" : "1 回ずつ表示"} onClick={() => onToggle(row.key)}>
              <ChevronRight size={13} className="tool-chevron" />
            </button>
          ) : (
            <span className="activity-expand-space" />
          )}
          <button type="button" className="activity-line" title="会話のこの場所へ移る" onClick={() => onOpen(row)} onContextMenu={(e) => onMenu(row, e)}>
            <span className="activity-agent">{name}</span>
            <span className="activity-text">{rel(row.text)}</span>
            <Meta row={row} />
          </button>
          {pickable && (
            <span className="activity-open-actions">
              <IconButton icon={MessageSquare} iconSize={13} label="会話の流れの中で見る" onClick={() => onPick(row, "inline")} />
              <IconButton icon={PanelRight} iconSize={13} label="右の欄で開く" onClick={() => onPick(row, "side")} />
            </span>
          )}
        </div>
        {expandable && expanded && (
          <div className="activity-calls">
            {row.tools!.map((call) => {
              const ms = callDuration(call);
              return (
                <button
                  key={call.use.id}
                  type="button"
                  className="activity-call"
                  title="会話のこの場所へ移る"
                  onClick={() => onOpen(row, call.use.id)}
                  onContextMenu={(e) => onMenu(row, e, call.use.id)}
                >
                  <span className="activity-call-time">{formatStamp(call.use.created_at)}</span>
                  <span className="activity-text">{rel(toolText().describeTool(call.use.data.name, (call.use.data.input ?? {}) as Record<string, unknown>))}</span>
                  <span className="activity-meta">{ms !== undefined ? formatDuration(ms) : row.running ? <Elapsed since={call.use.created_at} /> : null}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/** 行は中身が同じなら描き直さない（作業中は記録が届くたびに行の配列が作り直されるため） */
export const ActivityLine = memo(
  ActivityLineView,
  (a, b) =>
    a.row.key === b.row.key &&
    a.row.text === b.row.text &&
    a.row.running === b.row.running &&
    a.row.failed === b.row.failed &&
    a.row.eventId === b.row.eventId &&
    a.row.at === b.row.at &&
    a.row.durationMs === b.row.durationMs &&
    a.row.tools?.length === b.row.tools?.length &&
    a.rail === b.rail &&
    a.width === b.width &&
    a.name === b.name &&
    a.hues === b.hues &&
    a.rel === b.rel &&
    a.expanded === b.expanded &&
    a.highlighted === b.highlighted &&
    a.current === b.current &&
    a.rowRef === b.rowRef &&
    (a.onPick === undefined) === (b.onPick === undefined),
);

const hueOf = (hues: ReadonlyMap<string, number>, agent: string | null) => (agent === null ? undefined : hues.get(agent));

/** 右端: 実行中は回る印と経過、終わったものはかかった時間 */
function Meta({ row }: { row: ActivityRow }) {
  if (row.running)
    return (
      <span className="activity-meta">
        <span className="spinner small" aria-hidden />
        <Elapsed since={row.at} />
      </span>
    );
  return <span className="activity-meta">{row.durationMs !== undefined ? formatDuration(row.durationMs) : null}</span>;
}

/** 線の欄（縦の線・起動で右へ分かれる線・節）。位置は列の番号から決め、色は持ち主の色（メインは灰色） */
function Rails({ rail, width, hues }: { rail: RailRow; width: number; hues: ReadonlyMap<string, number> }) {
  const x = (col: number) => col * RAIL_COL + RAIL_COL / 2;
  return (
    <span className="activity-rails" style={{ width: width * RAIL_COL }} aria-hidden>
      {rail.segments.map((s) => (
        <span
          key={s.col}
          className={cx("activity-rail", s.agent === null && "main", s.from === "node" && "from-node", s.to === "node" && "to-node", s.open && "open", s.joins && "joins")}
          style={{ left: x(s.col), ...agentHueStyle(hueOf(hues, s.agent)) }}
        />
      ))}
      {rail.branch && (
        <span
          className="activity-rail-branch"
          style={{ left: x(rail.branch.from), width: x(rail.branch.to) - x(rail.branch.from) + 1, ...agentHueStyle(hues.get(rail.branch.agent)) }}
        />
      )}
      <span className="activity-rail-node" style={{ left: x(rail.col) }} />
    </span>
  );
}
