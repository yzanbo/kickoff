// コアを起動できないとき（DB が壊れている・ないなど）のダイアログの文とボタン（Electron に依らない純粋な計算。聞く順番は startFailureAsk.ts）
import type { RestoreChoice } from "@/foundation/core/db/restore";
import type { StartFailure } from "@/foundation/core/db/startFailure";

/** 押す前に確かめる文 */
export interface FailureConfirm {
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

/** 控えに戻すと、なくなるものと残るもの（kept = いまの DB をどうするか。残すものがなければ空） */
const restoreEffects = (at: number, kept: string): string =>
  [
    `${backupTime(at)} の控えのあとの会話はなくなります。設定・プロジェクトの信頼・スマホの連携も、控えの時点に戻ります。`,
    `プロジェクトのファイルは変わりません。${kept}`,
  ].join("\n");

/** コアを止めると止まるもの */
const stoppingOf = (runningChats: number): string => (runningChats > 0 ? `作業中のチャット ${runningChats} 件とターミナル` : "ターミナル");

/** 使っている最中に起動し直す前の確かめ */
export const rerunInUseConfirm = (runningChats: number): FailureConfirm => ({
  message: "Kickoff を起動し直しますか？",
  detail: `${stoppingOf(runningChats)}を止めて起動し直します。ウィンドウは開いたまま、読み込み直します。`,
  label: "起動し直す",
});

/** 使っている最中に控えに戻す前の確かめ（終わるまで待たずに止める。待つ間の会話も、戻すとなくなるため） */
export function restoreInUseConfirm(at: number, runningChats: number): FailureConfirm {
  return {
    message: `${backupDay(at)} の控えに戻しますか？`,
    detail: `${stoppingOf(runningChats)}を止めて戻します。\n${restoreEffects(at, "いまのデータベースは、別の名前で残します。")}`,
    label: "控えに戻す",
  };
}

const FRESH_EFFECTS = "チャットや設定が何もない状態で始めます。控えと、いまあるゴミ箱・添付のファイルは、消さずに残します。";
/** 控えに戻すこともできるときだけ確かめる（押し間違えると、戻せるのに何もない状態で始まるため） */
const FRESH_CONFIRM: FailureConfirm = { message: "新しく始めますか？", detail: FRESH_EFFECTS, label: "新しく始める" };

const HEADS: Partial<Record<StartFailure["kind"], string>> = {
  damaged: "Kickoff のデータベースが壊れています",
  missing: "Kickoff のデータベースが見つかりません",
  restore: "控えに戻しましたが、Kickoff を起動できません",
  fresh: "新しく始めましたが、Kickoff を起動できません",
};

/** 控えに戻すと、いまの DB がどうなるか（missing は残すものがない） */
const KEPT: Partial<Record<StartFailure["kind"], string>> = {
  damaged: "壊れたデータベースは、別の名前で残します。",
  restore: "戻す前のデータベースは、別の名前で残っています。",
};

/**
 * 選べるもの（控えに戻す・新しく始める・入れ替える前に戻す）があるときのダイアログ。なければ null（いつもの「起動できません」を出す）。
 * 何がなくなり何が残るかはここに書き、押したらそのまま行う（同じことを 2 回聞かない）。quits = 選ばなければ終了する
 */
export function failureDialogOf(failure: StartFailure, quits: boolean): FailureDialog | null {
  const { kind, offer, canUndo } = failure;
  // 壊れていて戻せる控えもないときは、新しく始めるほかに Kickoff を使う道がない
  const fresh = kind === "missing" || (kind === "damaged" && !offer);
  const buttons: FailureButton[] = [];
  if (offer) buttons.push({ label: `${backupDay(offer.at)} の控えに戻す`, answer: { kind: "restore", name: offer.name }, confirm: null });
  if (canUndo) buttons.push({ label: `${kind === "fresh" ? "始める" : "戻す"}前のデータベースに戻す`, answer: { kind: "undo" }, confirm: null });
  if (fresh) buttons.push({ label: "新しく始める", answer: { kind: "fresh" }, confirm: offer ? FRESH_CONFIRM : null });
  if (buttons.length === 0) return null;
  const none = failure.backupsUnusable ? "控えはありますが、どれも使えません。" : "使える控えはありません。";
  const freshLine = fresh ? `\n新しく始めると、${FRESH_EFFECTS}${kind === "damaged" ? "壊れたデータベースも、別の名前で残します。" : ""}` : "";
  const about = offer ? `控えに戻すと、${restoreEffects(offer.at, KEPT[kind] ?? "")}` : `${none}${freshLine}`;
  return {
    message: HEADS[kind] ?? "Kickoff を起動できません",
    detail: `${about}\n\n${failure.message}`,
    buttons: [...buttons, { label: quits ? "終了" : "あとで", answer: "later", confirm: null }],
  };
}
