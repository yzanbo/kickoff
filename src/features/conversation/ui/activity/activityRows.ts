// 動き（メインとすべてのサブエージェントの動きを、1 本の時系列に並べる表示）の行の組み立て。純粋な関数
import type { ChatEvent } from "@shared/chat/chatEvent";
import { relayedText } from "@shared/chat/prompts";
import { workplaceMoveLine } from "@shared/workplaceMove/workplaceMoves";
import { TRANSCRIPT_HANDOFF_LINE } from "@shared/chat/boundaries";
import { providerSwitchLine } from "@shared/providerSwitch/providerSwitch";
import type { SubagentEntry } from "@shared/chat/subagents";
import { TREE_MAX_DEPTH, walkDown } from "@shared/foundation/tree";
import { subagentState } from "@shared/chat/subagentState";
import { describeVisual } from "@shared/visuals/aiVisual";
import type { ToolCall } from "@/features/chat/ui";
import { groupEvents, type TimelineItem } from "@/features/conversation/ui/timelineItems";
import { turnExtrasOf, type TurnExtras } from "@/features/conversation/ui/timeline/turnExtras";
import { toolCallTexts } from "@/features/conversation/ui/tools/toolCallTexts";
import { toolText } from "@/features/chat/ui";
import { toolSpan } from "@/features/conversation/ui/tools/toolTimes";
import type { ActivityFilter } from "@/features/chat/ui";
import { subagentEvents, childrenOf, scopeOf, type SubagentTree, subagentStatusLabel } from "@/features/subagents/ui";

/** 行の種類（指示・返答・ツールのまとまり・サブエージェントの起動・その終わり・お知らせ・作業の終わり・中の手順が届かないもののいまの動き） */
type ActivityKind = "prompt" | "reply" | "tools" | "launch" | "end" | "note" | "turn" | "now";

/** 動きの 1 行（時刻・誰が・何を） */
export interface ActivityRow {
  key: string;
  kind: ActivityKind;
  /** 誰の動きか（メインエージェント = null、サブエージェント = 一覧の行のキー） */
  agent: string | null;
  /** 始めた時刻（並べる順） */
  at: string;
  /** かかった時間（ツールのまとまり・サブエージェントの起動から終わりまで・作業の始まりから終わりまで。分からなければ undefined） */
  durationMs?: number;
  /** 1 行の文 */
  text: string;
  /** 会話のその場所へ移るときの記録の ID */
  eventId?: number;
  /** ツールのまとまりの中身（押すと広げる） */
  tools?: ToolCall[];
  /** 起動したサブエージェント（launch。一覧の行のキー） */
  child?: string;
  /** 実行中（結果の届いていないツール） */
  running?: boolean;
  /** 失敗・エラー */
  failed?: boolean;
}

/**
 * 動きの行が指すサブエージェントと、その中の記録（押したときに開くもの）。起動の行は起動した子（その画面・カードの初めから）、
 * 終わり・いまの行はそのサブエージェント、サブエージェントの中の行はその記録（eventId を渡せば、まとめたツールのうちのその 1 回）。
 * メインの行は null（会話のその場所へ移るだけ）
 */
export function agentTargetOf(row: ActivityRow, eventId = row.eventId): { key: string; eventId?: number } | null {
  if (row.kind === "launch" && row.child) return { key: row.child };
  if ((row.kind === "end" || row.kind === "now") && row.agent !== null) return { key: row.agent };
  return row.agent === null ? null : { key: row.agent, eventId };
}

const firstLine = (text: string): string => text.split("\n").find((line) => line.trim())?.trim() ?? "";
const elapsed = (from: string | undefined, to: string | undefined): number | undefined =>
  from && to ? Math.max(0, Date.parse(to) - Date.parse(from)) : undefined;

/** エージェントの呼び名（メインエージェント = null・undefined、サブエージェントは説明。一覧にないものは「サブエージェント」） */
export const agentName = (tree: SubagentTree, key: string | null | undefined): string =>
  key === null || key === undefined ? "メインエージェント" : (tree.byKey.get(key)?.description ?? "サブエージェント");

/**
 * メインとすべてのサブエージェントの記録を、時刻の順に 1 本に並べた行にする。それぞれの流れは会話と同じまとめ方（groupEvents）で、
 * 続けてのツールは 1 行（押すと広げる）、自分の指示・返答は 1 行目だけ。サブエージェントは起動の行（起動した側）から始まり、
 * 終わりの行（報告・失敗・中断）で終わる。busy: メインが作業中か（結果の届いていないツールを実行中として見せる）
 */
export function activityRows(events: ChatEvent[], tree: SubagentTree, busy: boolean): ActivityRow[] {
  const rows: ActivityRow[] = [];
  // メインの最後の作業の終わり（それより前の結果のない呼び出しは、中断したもので実行中ではない）
  const lastResult = events.findLast((e) => e.type === "result");
  const mainFloor = lastResult ? Date.parse(lastResult.created_at) : -Infinity;
  const relays = [...tree.byKey.values()].filter((s) => s.agentId !== undefined);

  // 作業の終わりの付け足し（作業時間を出すための始まりの時刻）
  const extras = turnExtrasOf(events);
  const push = (items: TimelineItem[], owner: SubagentEntry | undefined) => {
    const agent = owner?.key ?? null;
    for (const item of items) {
      const row = rowOf(item, agent, owner, { busy, mainFloor, relays, tree, extras });
      if (row) rows.push(row);
    }
  };
  push(groupEvents(events), undefined);
  // サブエージェントは親のあとに（同じ時刻なら、起動の行が先に来るように）
  walkDown(childrenOf(tree, undefined), (s) => childrenOf(tree, s.key), (entry) => {
    // 流れごとの記録だけを索引から取り出して渡す（サブエージェントごとに記録の全体をたどらない。カードと同じ subagentEvents）
    const scope = scopeOf(entry);
    const items = groupEvents(subagentEvents(events, events, scope, entry.key, undefined), scope);
    push(items, entry);
    if (entry.status === "running" && items.length === 0 && entry.lastTool && entry.lastActivityAt) {
      // 中の手順が届かない（孫より深い）実行中のもの: 途中経過の最後のツールを、いまの動きとして 1 行
      rows.push({ key: `now-${entry.key}`, kind: "now", agent: entry.key, at: entry.lastActivityAt, text: `いま: ${entry.lastTool}`, running: true });
    }
    if (entry.status !== "running" && entry.endedAt) {
      // 終わりの文: 親が受け取った完了は報告先、受け取り待ちはそれを添え、ほか（失敗・通信で中断・中断・届いていない・やり直し済み）はカード・一覧と同じ状態の文
      const { state, detail } = subagentState(entry);
      const reported = entry.status === "completed" && (detail === null || detail === "awaiting");
      rows.push({
        key: `end-${entry.key}`,
        kind: "end",
        agent: entry.key,
        at: entry.endedAt,
        durationMs: entry.durationMs ?? elapsed(entry.startedAt, entry.endedAt),
        text: reported ? `報告 → ${agentName(tree, entry.parentKey)}${detail === "awaiting" ? "（受け取り待ち）" : ""}` : subagentStatusLabel(entry),
        failed: state === "failed",
        ...(entry.endEventId !== undefined ? { eventId: entry.endEventId } : {}),
      });
    }
  });
  // 時刻の順（同じ時刻なら入れた順のまま。Array.prototype.sort は安定）
  return rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

interface RowContext {
  busy: boolean;
  mainFloor: number;
  relays: SubagentEntry[];
  tree: SubagentTree;
  extras: ReadonlyMap<number, TurnExtras>;
}

function isToolRunning(pending: boolean, latestStart: string, owner: SubagentEntry | undefined, ctx: RowContext): boolean {
  return pending && (owner ? owner.status === "running" : ctx.busy && Date.parse(latestStart) > ctx.mainFloor);
}

/** 流れの項目 1 つを、動きの 1 行にする（考えた行・裏のサブエージェントの終わりの 1 行など、出さないものは null） */
function rowOf(item: TimelineItem, agent: string | null, owner: SubagentEntry | undefined, ctx: RowContext): ActivityRow | null {
  // 図（show_visual / update_visual / コア記録）・子チャットを作った呼び出しは、動きではツールの 1 行と同じ（「図を描く: 構成図（SVG）」）
  if (item.kind === "createdChild") return rowOf({ kind: "tools", key: item.key, tools: [item.call] }, agent, owner, ctx);
  if (item.kind === "visual") {
    if (!item.visual) return item.call ? rowOf({ kind: "tools", key: item.key, tools: [item.call] }, agent, owner, ctx) : null;
    const d = item.visual.data;
    const detail = describeVisual({ title: "title" in d ? d.title : undefined, kind: "kind" in d ? d.kind : undefined });
    const label = d.action === "error" ? (d.tool === "update" ? "図の描き直しに失敗" : "図の描画に失敗") : d.action === "update" ? "図を描き直す" : "図を描く";
    const text = detail ? `${label}: ${detail}` : label;
    const call = item.call;
    const span = call ? toolSpan([call]) : undefined;
    const durationMs = call?.result && span ? elapsed(span.start, span.end) : undefined;
    const running = Boolean(call && span && isToolRunning(!call.result, span.latestStart, owner, ctx));
    return {
      key: item.key,
      kind: "tools",
      agent,
      at: call ? call.use.created_at : item.visual.created_at,
      ...(durationMs !== undefined ? { durationMs } : {}),
      text,
      eventId: item.visual.id,
      ...(call ? { tools: [call] } : {}),
      ...(running ? { running } : {}),
      ...(d.action === "error" || call?.result?.data.is_error ? { failed: true } : {}),
    };
  }
  if (item.kind === "tools") {
    const { tools } = item;
    const span = toolSpan(tools);
    const pending = tools.some((t) => !t.result);
    const running = isToolRunning(pending, span.latestStart, owner, ctx);
    const first = tools[0].use.data;
    return {
      key: item.key,
      kind: "tools",
      agent,
      at: span.start,
      durationMs: pending ? undefined : elapsed(span.start, span.end),
      // 1 件ならそのツールの中身（「コマンド: npm test」）、いくつもならまとめ（「2個のファイルを読み取り および 1回検索」）
      text: tools.length === 1 ? toolText().describeTool(first.name, (first.input ?? {}) as Record<string, unknown>) : toolText().summarizeTools(toolCallTexts(tools)),
      eventId: tools[0].use.id,
      tools,
      ...(running ? { running } : {}),
      ...(tools.some((t) => t.result?.data.is_error) ? { failed: true } : {}),
    };
  }
  if (item.kind === "subagent") {
    const child = ctx.tree.byKey.get(item.call.use.data.id);
    const input = (item.call.use.data.input ?? {}) as { description?: string };
    return {
      key: item.key,
      kind: "launch",
      agent,
      at: item.call.use.created_at,
      text: `サブエージェント「${child?.description ?? input.description ?? "サブエージェント"}」を起動`,
      eventId: item.call.use.id,
      child: item.call.use.data.id,
    };
  }
  if (item.kind === "subagentEnd") return null;
  const e = item.event;
  const base = { key: item.key, agent, at: e.created_at, eventId: e.id };
  switch (e.type) {
    case "user": {
      // チャット欄から伝えたサブエージェントへの指示は、宛先を添える
      for (const s of ctx.relays) {
        const inner = relayedText(e.data.text, s.agentId!);
        if (inner !== undefined) return { ...base, kind: "prompt", text: `伝える → ${s.description}「${firstLine(inner)}」` };
      }
      return { ...base, kind: "prompt", text: `指示「${firstLine(e.data.text)}」` };
    }
    case "text":
      return { ...base, kind: "reply", text: `${agent === null ? "返答" : "発言"}「${firstLine(e.data.text)}」` };
    case "result": {
      const status = e.data.status;
      return {
        ...base,
        kind: "turn",
        text: status === "cancelled" ? "作業を中断" : status === "failed" ? "作業が失敗" : "作業の終わり",
        durationMs: elapsed(ctx.extras.get(e.id)?.start, e.created_at),
        ...(status === "failed" ? { failed: true } : {}),
      };
    }
    case "compact":
      return { ...base, kind: "note", text: `会話を要約しました（${e.data.trigger === "auto" ? "自動" : "手動"}）` };
    case "context_cleared":
      return { ...base, kind: "note", text: "コンテキストを消去（ここから新しい会話）" };
    case "provider_switched":
      return { ...base, kind: "note", text: providerSwitchLine(e.data) };
    case "workplace_moved":
      return { ...base, kind: "note", text: workplaceMoveLine(e.data) };
    case "transcript_handoff":
      return { ...base, kind: "note", text: TRANSCRIPT_HANDOFF_LINE };
    case "notice":
      return { ...base, kind: "note", text: firstLine(e.data.message) };
    case "error":
      return { ...base, kind: "note", text: firstLine(e.data.message), failed: true };
    default:
      return null;
  }
}

/** そのサブエージェントと、その中で起動したもの（入れ子ごと）のキー */
export function agentScope(tree: SubagentTree, key: string): Set<string> {
  const keys = new Set<string>([key]);
  walkDown(childrenOf(tree, key), (s) => childrenOf(tree, s.key), (s) => void keys.add(s.key), { max: TREE_MAX_DEPTH - 1 });
  return keys;
}

/** 絞り込んだ行（メインだけ = メインの行、サブエージェント = そのサブエージェントと配下の行。その起動の行は外し、自分の線から始める） */
export function filterActivity(rows: ActivityRow[], tree: SubagentTree, filter: ActivityFilter): ActivityRow[] {
  if (filter.kind === "all") return rows;
  if (filter.kind === "main") return rows.filter((r) => r.agent === null);
  const keys = agentScope(tree, filter.key);
  return rows.filter((r) => r.agent !== null && keys.has(r.agent));
}

/** そのサブエージェント（agentScope）の行の位置（その起動の行も含む。「動きで見る」で強調して順に移る） */
export function focusedRowIndexes(rows: readonly ActivityRow[], scope: ReadonlySet<string>): number[] {
  const hits: number[] = [];
  rows.forEach((r, i) => {
    if ((r.agent !== null && scope.has(r.agent)) || (r.child !== undefined && scope.has(r.child))) hits.push(i);
  });
  return hits;
}
