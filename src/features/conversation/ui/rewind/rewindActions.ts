// 巻き戻しの確かめ（会話だけ・ファイルだけ・両方）。ファイルは Kickoff が作業の始めと終わりに取る控えから戻す（どの AI でも。コアの rewind-files）
import type { FileRestorePlan } from "@shared/chat/fileRestore";
import { turnsApi } from "@/features/chat/ui";
import { alert, confirm, reportFailure } from "@/foundation/ui/kit/ask";
import { errorMessage } from "@shared/foundation/errors";
import { askFileRestore } from "./FileRestoreDialog";
import { FILE_RESTORE_TITLES, hasFileLists, restoreMessage, type FileRestoreChoice } from "./fileRestoreModel";

/** その発言を送る前の状態に戻すときの一覧（戻せない（控えがない）なら、その理由の文） */
async function preview(chatId: number, eventId: number): Promise<FileRestorePlan | string> {
  return turnsApi.rewindFiles(chatId, eventId).catch((e: unknown) => errorMessage(e));
}

/**
 * 書き直して送り直す前の確かめ。一覧に出すものがあれば、一覧を見せて「会話だけ」「ファイルも」から選んでもらう
 * （なければ、会話だけの確かめ）。やめたら null
 */
export async function confirmRewindSend(chatId: number, eventId: number): Promise<FileRestoreChoice | null> {
  const plan = await preview(chatId, eventId);
  if (typeof plan !== "string" && hasFileLists(plan)) return askFileRestore("send", plan);
  const ok = await confirm({
    title: FILE_RESTORE_TITLES.send,
    message: typeof plan !== "string" ? restoreMessage("send", plan) : `この発言から後ろのやり取りは消えます。ファイルは元に戻りません（${plan.replace(/。$/, "")}）。`,
    confirmLabel: "送り直す",
  });
  return ok ? { restoreFiles: false, changedElsewhere: [] } : null;
}

/** ファイルだけを、その発言を送る前の状態に戻す（会話はそのまま）。先に一覧を見せて確かめる */
export async function restoreFilesBefore(chatId: number, eventId: number): Promise<void> {
  const fail = reportFailure("ファイルを戻せませんでした");
  let plan: FileRestorePlan;
  try {
    plan = await turnsApi.rewindFiles(chatId, eventId);
  } catch (e) {
    return fail(e);
  }
  if (!hasFileLists(plan)) {
    await alert("戻すファイルはありません", "この発言のあとの作業で変わったファイルはありません。");
    return;
  }
  const choice = await askFileRestore("files", plan);
  if (choice?.restoreFiles) await turnsApi.rewindFiles(chatId, eventId, choice.changedElsewhere).then(() => undefined, fail);
}
