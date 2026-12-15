// チャットの記録（user・init・effort・result・provider_switched）から、作業ごとに確認できた実行値（モデル・推論の深さ）を束ねる。
// 子チャットのカードは、次の作業の実行値が届くまで前回の作業の実行値を保ち、切り替えたらその作業で確認できた項目だけを表示する
import type { TurnEffort } from "@shared/ai/runSpec";
import type { ChatEvent } from "./chatEvent";

/** 記録から確認できた、1 つの作業の実行値（モデル・深さ・モード） */
export interface TurnRuntime {
  model: string | null;
  /** 記録 effort がない過去の記録・actual_effort なしの AI 向けの、init の深さ */
  initEffort: string | null;
  permissionMode: string | null;
  /** 記録 effort から読んだ、その作業の実際の深さと予定（記録 effort がなければ null） */
  effort: TurnEffort | null;
}

interface TurnBucket {
  model: string | null;
  initEffort: string | null;
  permissionMode: string | null;
  hasInit: boolean;
  hasPlannedEffort: boolean;
  plannedEffort: string | null;
  actualEffort: string | null;
  hasRuntimeEvent: boolean;
  manualCompact: boolean;
}

const nonEmpty = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

function emptyTurn(): TurnBucket {
  return {
    model: null,
    initEffort: null,
    permissionMode: null,
    hasInit: false,
    hasPlannedEffort: false,
    plannedEffort: null,
    actualEffort: null,
    hasRuntimeEvent: false,
    manualCompact: false,
  };
}

/** その作業で確認できた推論の深さ（actual_effort 対応 AI では init.effort の要求値・選択値を実行値として採用しない） */
function confirmedEffortOf(turn: TurnBucket, actualEffort: boolean): string | null {
  if (actualEffort) return turn.actualEffort;
  if (turn.actualEffort !== null) return turn.actualEffort;
  if (turn.hasPlannedEffort) return null;
  return turn.initEffort;
}

/**
 * 記録の並び（古い順）を作業ごとに束ね、実行値（モデルまたは推論の深さ）が 1 つ以上確認できた最新の作業を返す。
 * - AI を切り替えた（provider_switched）より前の作業は別 AI の値なので使わない。
 * - 次の作業が始まっていても、その作業のモデル・深さのどちらもまだ届いていなければ、前回の作業の実行値を保つ。
 * - 次の作業で片方でも実行値が届いたら新しい作業に切り替え、別の作業の値を混ぜない。
 * - どの作業にも確認できた実行値がなければ null（選択値だけで補わない）
 */
export function latestTurnRuntime(events: readonly ChatEvent[], opts: { actualEffort?: boolean } = {}): TurnRuntime | null {
  let start = 0;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].type === "provider_switched") {
      start = i + 1;
      break;
    }
  }

  const turns: TurnBucket[] = [];
  let current: TurnBucket | null = null;
  const openTurn = (): TurnBucket => {
    const next = emptyTurn();
    turns.push(next);
    return next;
  };

  for (let i = start; i < events.length; i++) {
    const e = events[i];
    if (e.type === "user") {
      // 自動・手動の圧縮前指示と作業中の追加発言（tell）で進行中の作業を分断しない
      if (e.data.pre_compact) continue;
      if (!current) current = openTurn();
      continue;
    }
    if (e.type === "compact") {
      if (e.data.trigger === "manual") {
        current ??= openTurn();
        current.manualCompact = true;
        current = null;
      }
      continue;
    }
    if (e.type === "result") {
      current = null;
      continue;
    }
    if (e.type === "effort") {
      if (e.data.agent_id !== undefined) continue;
      if (e.data.planned) {
        if (!current || current.hasPlannedEffort || current.hasRuntimeEvent) current = openTurn();
        current.hasPlannedEffort = true;
        current.plannedEffort = e.data.level;
      } else {
        current ??= openTurn();
        const level = nonEmpty(e.data.level);
        if (level !== null) {
          current.actualEffort = level;
          current.hasRuntimeEvent = true;
        }
      }
      continue;
    }
    if (e.type === "init") {
      if (!current || current.hasInit) current = openTurn();
      current.hasInit = true;
      const model = nonEmpty(e.data.model);
      const initEffort = nonEmpty(e.data.effort);
      const permissionMode = nonEmpty(e.data.permission_mode);
      if (model !== null) current.model = model;
      if (initEffort !== null) current.initEffort = initEffort;
      if (permissionMode !== null) current.permissionMode = permissionMode;
      current.hasRuntimeEvent = true;
    }
  }

  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    if (turn.manualCompact) continue;
    const confirmedEffort = confirmedEffortOf(turn, Boolean(opts.actualEffort));
    if (turn.model === null && confirmedEffort === null) continue;
    const usesEffortEvents = Boolean(opts.actualEffort) || turn.actualEffort !== null || turn.hasPlannedEffort;
    const effort: TurnEffort | null = usesEffortEvents ? { actual: turn.actualEffort, planned: turn.plannedEffort } : null;
    return {
      model: turn.model,
      initEffort: usesEffortEvents ? null : turn.initEffort,
      permissionMode: turn.permissionMode,
      effort,
    };
  }

  return null;
}
