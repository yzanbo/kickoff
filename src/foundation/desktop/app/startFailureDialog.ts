// コアを起動できないとき（DB が壊れている・ないなど）のダイアログの文とボタン（Electron に依らない純粋な計算。出すのは startFailureAsk.ts）
import type { RestoreChoice } from "@/foundation/core/db/restore";
import type { StartFailure } from "@/foundation/core/db/startFailure";

/** 押す前に確かめる文 */
interface FailureConfirm {
  message: string;
  detail: string;
  /** 進むボタンの文（もう一方は「やめる」） */
  label: string;
}

interface FailureButton {
  label: string;
  /** later = 何もしない（起動のときは終了する） */
  answer: RestoreChoice | "later";
  confirm: FailureConfirm | null;
}

interface FailureDialog {
  message: string;
  detail: string;
  /** 最後が、何もしないボタン */
  buttons: FailureButton[];
}

const pad = (n: number) => String(n).padStart(2, "0");
/** 控えの日（この Mac の時刻で「12/21」） */
const backupDay = (at: number): string => `${new Date(at).getMonth() + 1}/${new Date(at).getDate()}`;
const backupTime = (at: number): string => `${backupDay(at)} ${new Date(at).getHours()}:${pad(new Date(at).getMinutes())}`;

/** 控えに戻す前の確かめ。keeps = いまの DB を別の名前で残すか（DB がなければ残すものがない） */
const restoreConfirmOf = (at: number, keeps: boolean): FailureConfirm => ({
  message: `${backupDay(at)} の控えに戻しますか？`,
  detail: [
    `${backupTime(at)} の控えのあとの会話はなくなります。設定・プロジェクトの信頼・スマホの連携も、控えの時点に戻ります。`,
    `プロジェクトのファイルは変わりません。${keeps ? "いまのデータベースは、別の名前で残します。" : ""}`,
  ].join("\n"),
  label: "控えに戻す",
});

/** 使っている最中に控えに戻す前の確かめ（終わるまで待たずに止める。待つ間の会話も、戻すとなくなるため） */
export function restoreInUseConfirm(at: number, runningChats: number): FailureConfirm {
  const confirm = restoreConfirmOf(at, true);
  const stopping = runningChats > 0 ? `作業中のチャット ${runningChats} 件とターミナル` : "ターミナル";
  return { ...confirm, detail: `${stopping}を止めて戻します。\n${confirm.detail}` };
}

const FRESH_CONFIRM: FailureConfirm = {
  message: "新しく始めますか？",
  detail: "チャットや設定が何もない状態で始めます。控えと、いまあるゴミ箱・添付のファイルは、消さずに残します。",
  label: "新しく始める",
};

const HEADS: Partial<Record<StartFailure["kind"], string>> = {
  damaged: "Kickoff のデータベースが壊れています",
  missing: "Kickoff のデータベースが見つかりません",
  restore: "控えに戻しましたが、Kickoff を起動できません",
};

/** 選べるもの（控えに戻す・新しく始める・戻す前に戻す）があるときのダイアログ。なければ null（いつもの「起動できません」を出す） */
export function failureDialogOf(failure: StartFailure, starting: boolean): FailureDialog | null {
  const { kind, offer, canUndo } = failure;
  const buttons: FailureButton[] = [];
  if (offer) buttons.push({ label: `${backupDay(offer.at)} の控えに戻す`, answer: { kind: "restore", name: offer.name }, confirm: restoreConfirmOf(offer.at, kind !== "missing") });
  if (canUndo) buttons.push({ label: "戻す前のデータベースに戻す", answer: { kind: "undo" }, confirm: null });
  if (kind === "missing") buttons.push({ label: "新しく始める", answer: { kind: "fresh" }, confirm: FRESH_CONFIRM });
  if (buttons.length === 0) return null;
  const none = failure.backupsUnusable ? "控えはありますが、どれも使えません。" : "使える控えはありません。";
  const about = offer ? `使える控えのうち、いちばん新しいものは ${backupTime(offer.at)} のものです。` : none;
  return {
    message: HEADS[kind] ?? "Kickoff を起動できません",
    detail: `${about}\n\n${failure.message}`,
    buttons: [...buttons, { label: starting ? "終了" : "あとで", answer: "later", confirm: null }],
  };
}
