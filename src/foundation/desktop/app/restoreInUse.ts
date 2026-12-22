// 使っている最中に、DB をいちばん新しい控えに戻す（確かめる → 終了と同じ手順で止める → 入れ替えて起こし直す。IPC の core.restoreBackup）
import type { CoreProcess } from "./coreProcess";
import { shutdownLimitMs } from "./shutdownLimit";
import { restoreInUseConfirm } from "./startFailureDialog";

export interface RestoreInUseDeps {
  core: Pick<CoreProcess, "call" | "replace">;
  /** いまは戻せないわけ（会議の録音中など。確かめている間に始まることもあるので 2 回見る） */
  blockedBy: () => string | null;
  /** 確かめのダイアログ（押したボタンの番号） */
  ask: (options: { message: string; detail: string; buttons: string[]; defaultId: number; cancelId: number }) => Promise<number>;
  /** ターミナルなどから起動した Electron のアプリを止める */
  stopChildApps: () => Promise<unknown>;
}

/** 戻せなければそのわけを返す（やめた・戻したなら null） */
export async function restoreLatestBackup({ core, blockedBy, ask, stopChildApps }: RestoreInUseDeps): Promise<string | null> {
  const before = blockedBy();
  if (before) return before;
  // 控えの中身は、止める前に確かめる（止めてから使えないと分かると、作業だけが止まる）
  const offer = await core.call("restoreOffer");
  if (!offer) return "使える控えがありません";
  // 大きな控えは調べるのに何秒もかかるので、作業中の数は聞く直前に数える
  const chats = await core.call("runningChats");
  const { message, detail, label } = restoreInUseConfirm(offer.at, chats.length);
  if ((await ask({ message, detail, buttons: [label, "やめる"], defaultId: 1, cancelId: 1 })) !== 0) return null;
  const after = blockedBy();
  if (after) return after;
  const lingering = await core.call("lingeringWork").catch(() => 0);
  await stopChildApps();
  const failed = await core.replace({ kind: "restore", name: offer.name }, shutdownLimitMs(lingering));
  return failed && `控えに戻せなかったので、元のまま起動し直しました。${failed}`;
}
