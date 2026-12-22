// 使っている最中に、DB をいちばん新しい控えに戻す（確かめる → 終了と同じ手順で止める → 入れ替えて起こし直す。IPC の core.restoreBackup）
import { desktopPlatform, hostPlatform } from "@/foundation/desktop/platform/index";
import { stopChildElectronApps } from "./childApps";
import type { CoreProcess } from "./coreProcess";
import { shutdownLimitMs } from "./shutdownLimit";
import { askSheet } from "./startFailureAsk";
import { restoreInUseConfirm } from "./startFailureDialog";

/** ターミナルなどから起動した Electron のアプリが終わるのを待つ上限 */
const CHILD_APPS_WAIT_MS = 3000;

/** 戻せなければそのわけを返す（やめた・戻したなら null）。blockedBy = いまは戻せないわけ（会議の録音中など。確かめている間に始まることもあるので 2 回見る） */
export async function restoreLatestBackup(core: CoreProcess, blockedBy: () => string | null): Promise<string | null> {
  const before = blockedBy();
  if (before) return before;
  // 控えの中身は、止める前に確かめる（止めてから使えないと分かると、作業だけが止まる）
  const [offer, chats] = await Promise.all([core.call("restoreOffer"), core.call("runningChats")]);
  if (!offer) return "使える控えがありません";
  const { message, detail, label } = restoreInUseConfirm(offer.at, chats.length);
  if ((await askSheet({ message, detail, buttons: [label, "やめる"], defaultId: 1, cancelId: 1 })) !== 0) return null;
  const after = blockedBy();
  if (after) return after;
  const lingering = await core.call("lingeringWork").catch(() => 0);
  await stopChildElectronApps(CHILD_APPS_WAIT_MS, hostPlatform, desktopPlatform);
  const failed = await core.replace({ kind: "restore", name: offer.name }, shutdownLimitMs(lingering));
  return failed && `控えに戻せなかったので、元のまま起動し直しました。${failed}`;
}
