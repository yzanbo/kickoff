// 設定のダイアログの上の更新の知らせと、⚙ の印の決まり（純粋な関数）
import { noticeVersionOf } from "@shared/updates/state";
import type { UpdateState } from "@shared/updates/types";

/** 更新の知らせのボタン */
export const NOTICE_ACTIONS = ["install", "skip", "cancel", "notes", "releases"] as const;
export type NoticeAction = (typeof NOTICE_ACTIONS)[number];
export const NOTICE_ACTION_LABELS: Record<NoticeAction, string> = {
  install: "更新して開き直す",
  skip: "このバージョンは飛ばす",
  cancel: "取り消す",
  notes: "変わった点",
  releases: "ダウンロードのページを開く",
};

export interface UpdateNoticeContent {
  /** error は入れられなかった・確かめられなかったとき */
  tone: "info" | "error";
  text: string;
  /** ダウンロードの進み具合（0〜100。出さないときは null） */
  percent: number | null;
  actions: NoticeAction[];
}

/** 開き直すのを待っているもの（「作業中のチャット 2 件・会議の録音中」。ないものは出さない） */
function waitingText(state: { running: number; recording: boolean }): string {
  return [...(state.running > 0 ? [`作業中のチャット ${state.running} 件`] : []), ...(state.recording ? ["会議の録音中"] : [])].join("・");
}

/** 更新の知らせの中身（出さないときは null。currentVersion は「最新のバージョンです」に添える、いまのバージョン） */
export function noticeOf(state: UpdateState, currentVersion: string): UpdateNoticeContent | null {
  const info = (text: string, actions: NoticeAction[] = [], percent: number | null = null): UpdateNoticeContent => ({ tone: "info", text, percent, actions });
  switch (state.kind) {
    case "idle":
      return null;
    case "checking":
      return info("新しいバージョンを確かめています…");
    case "latest":
      return info(`最新のバージョンです（${currentVersion}）`);
    case "unreachable":
      return { tone: "error", text: "新しいバージョンを確かめられませんでした。ネットワークを確かめて、もう一度試してください", percent: null, actions: [] };
    case "downloading":
      return info(`新しいバージョン ${state.version} をダウンロードしています（${Math.floor(state.percent)}%）`, [], state.percent);
    case "ready":
      return info(`新しいバージョン ${state.version} があります`, ["install", "skip", "notes"]);
    case "waiting":
      return info(`作業が終わったら開き直します（${waitingText(state)}）`, ["cancel"]);
    case "confirming":
      return info("保存していない変更を確かめています…");
    case "held":
      return info("保存していない変更があるので、更新を待っています。保存してから、もう一度押してください", ["install", "cancel"]);
    case "installing":
      return info(`新しいバージョン ${state.version} を入れて開き直しています…`);
    case "failed":
      return { tone: "error", text: `新しいバージョン ${state.version} を入れられませんでした。ダウンロードのページから入れ直してください`, percent: null, actions: ["releases", "skip"] };
  }
}

/** ⚙ に印を付けるか（知らせる新しいバージョンがあるとき。メニューバーの印と同じ決まり） */
export const showsBadge = (state: UpdateState): boolean => noticeVersionOf(state) !== null;
