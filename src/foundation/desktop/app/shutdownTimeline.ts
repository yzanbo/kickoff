// 終了の片付けの段ごとにかかった時間を数え、起動の記録（startupLog）に書く 1 行を作る。
// 片付けの間はウィンドウを隠すので、遅かったときにどの段で待ったかを後から追えるようにする
import type { CoreCloseResult } from "./coreProcess";

export const SHUTDOWN_STAGES = ["running_chats", "confirm", "lingering", "child_apps", "core", "local_files", "storage"] as const;
export type ShutdownStage = (typeof SHUTDOWN_STAGES)[number];

export const SHUTDOWN_STAGE_LABELS: Record<ShutdownStage, string> = {
  running_chats: "作業中のチャットを聞く",
  confirm: "終了の確認",
  lingering: "裏の仕事を聞く",
  child_apps: "子の Electron",
  core: "コア",
  local_files: "ファイルの片付け",
  storage: "保存の書き出し",
};

interface StageRecord {
  startedAt: number;
  /** null = まだ終わっていない（片付けを打ち切った・確認中にもう一度終了を頼まれた） */
  ms: number | null;
  note: string | null;
}

export interface ShutdownTimeline {
  /** 段を測る。noteOf は終わったときの書き添え（null なら書かない）。失敗したら「失敗」と書いて投げ直す */
  measure<T>(stage: ShutdownStage, run: () => Promise<T>, noteOf?: (value: T) => string | null): Promise<T>;
  /** 片付け全体への書き添え（打ち切りなど） */
  note(text: string): void;
  /** 記録に書く 1 行（段は SHUTDOWN_STAGES の順。測っていない段は書かない） */
  summary(): string;
}

/** now はミリ秒の時刻。作った時刻を合計の始まりにする */
export function createShutdownTimeline(now: () => number): ShutdownTimeline {
  const startedAt = now();
  const stages = new Map<ShutdownStage, StageRecord>();
  const notes: string[] = [];
  return {
    async measure(stage, run, noteOf) {
      const record: StageRecord = { startedAt: now(), ms: null, note: null };
      stages.set(stage, record);
      try {
        const value = await run();
        record.note = noteOf?.(value) ?? null;
        return value;
      } catch (e) {
        record.note = "失敗";
        throw e;
      } finally {
        record.ms = now() - record.startedAt;
      }
    },
    note: (text) => void notes.push(text),
    summary() {
      const end = now();
      const parts = SHUTDOWN_STAGES.flatMap((stage) => {
        const record = stages.get(stage);
        if (!record) return [];
        const time = record.ms === null ? `${end - record.startedAt}ms で終わらず` : `${record.ms}ms`;
        return [`${SHUTDOWN_STAGE_LABELS[stage]} ${time}${record.note ? `（${record.note}）` : ""}`];
      });
      const total = `終了の片付け 合計 ${end - startedAt}ms${notes.length > 0 ? `（${notes.join("・")}）` : ""}`;
      return parts.length > 0 ? `${total}: ${parts.join("・")}` : total;
    },
  };
}

/** 子の Electron の段の書き添え（見つからなければ書かない。残った = 待つ上限までに終わらなかった） */
export function childAppsNote({ found, remaining }: { found: number; remaining: number }): string | null {
  if (found === 0) return null;
  return remaining > 0 ? `${found} 件・${remaining} 件が待つ上限までに終わらず` : `${found} 件`;
}

/** コアの段の書き添え */
export function coreCloseNote(result: CoreCloseResult): string | null {
  if (result === "terminated") return "待つ上限までに終わらず SIGTERM";
  if (result === "none") return "コアなし";
  return null;
}
