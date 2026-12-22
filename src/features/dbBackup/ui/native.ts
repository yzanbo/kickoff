// dbBackup が window.kickoff を読む所（控えに戻すのは、コアを止めて入れ替えるメインのプロセス）

/** いちばん新しい控えに戻す（確かめはメインがダイアログで出し、戻せたら画面を読み込み直す）。戻せなければ投げる */
export async function restoreBackup(): Promise<void> {
  const failed = await window.kickoff?.core.restoreBackup();
  if (failed) throw new Error(failed);
}
