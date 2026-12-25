// folderMove が window.kickoff を読む所（引っ越しは起動のときにだけ流れるので、コアを起こし直す）

/** Kickoff を起動し直す（確かめはメインがダイアログで出し、起動し直せたら画面を読み込み直す）。起動し直せなければ投げる */
export async function rerunCore(): Promise<void> {
  const failed = await window.kickoff?.core.rerun();
  if (failed) throw new Error(failed);
}
