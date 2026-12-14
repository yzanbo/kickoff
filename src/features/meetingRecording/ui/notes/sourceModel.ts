// 録る音の選び方（純粋な関数）: 一覧の並び（Mac の音すべて → 動いているアプリ → なし）と、初めに選んでおく音（前回と同じ）
import { FIRST_RECORDING_SOURCE, type MeetingRecordingApp, type MeetingRecordingSource } from "@shared/meetingRecording/types";

/** 選ぶ行 1 つ（key は選んだかを比べる鍵） */
export interface SourceOption {
  key: string;
  label: string;
  source: MeetingRecordingSource;
  /** 前回の音で、いまは動いていないアプリ（録り始めてから起動を待つ） */
  waiting: boolean;
}

/** 録る音の鍵 */
export const sourceKey = (s: MeetingRecordingSource): string => (s.kind === "app" ? `app:${s.bundle_id}` : s.kind);

/** アプリの名前のあとの区切り（英字・数字で終わる名前だけ「の」の前に空白を入れる。「Zoom の音」「システム設定の音」） */
const appWord = (name: string) => (/[\x21-\x7e]$/.test(name) ? `${name} ` : name);

/** 録る音の呼び名（メニューバー・⌘K と同じ） */
export function sourceLabel(s: MeetingRecordingSource): string {
  if (s.kind === "none") return "なし（マイクだけ）";
  if (s.kind === "all") return "Mac の音すべて";
  return `${appWord(s.name)}の音`;
}

/**
 * 一覧（先頭は「Mac の音すべて」、続けて動いているアプリ、最後に対面の会議の「なし（マイクだけ）」）。前回のアプリが動いていなければ、
 * アプリの並びの先頭にその行を足す（選べば、録りながら起動を待つ）
 */
export function sourceOptions(running: readonly MeetingRecordingApp[], last: MeetingRecordingSource | null): SourceOption[] {
  const waiting = last?.kind === "app" && !running.some((a) => a.bundle_id === last.bundle_id) ? [last] : [];
  const app = (a: MeetingRecordingApp, wait: boolean): SourceOption => {
    const source: MeetingRecordingSource = { kind: "app", bundle_id: a.bundle_id, name: a.name };
    return { key: sourceKey(source), label: wait ? `${appWord(a.name)}の音（起動を待ちます）` : sourceLabel(source), source, waiting: wait };
  };
  return [
    { key: "all", label: sourceLabel({ kind: "all" }), source: { kind: "all" }, waiting: false },
    ...waiting.map((a) => app(a, true)),
    ...running.map((a) => app(a, false)),
    { key: "none", label: sourceLabel({ kind: "none" }), source: { kind: "none" }, waiting: false },
  ];
}

/** 初めに選んでおく行の鍵（前回の音。まだ録ったことがなければ「Mac の音すべて」） */
export const initialSourceKey = (options: readonly SourceOption[], last: MeetingRecordingSource | null): string => {
  const key = sourceKey(last ?? FIRST_RECORDING_SOURCE);
  return options.some((o) => o.key === key) ? key : "all";
};
