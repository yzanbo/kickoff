// 使っている最中に、DB をいちばん新しい控えに戻す（確かめる → 終了と同じ手順で止める → 入れ替えて起こし直す。IPC の core.restoreBackup）
import type { CoreProcess } from "./coreProcess";
import type { SheetQuestion } from "./sheet";
import { shutdownLimitMs } from "./shutdownLimit";
import { restoreInUseConfirm } from "./startFailureDialog";

/** 控えに戻してよいか（会議の録音の行き先は DB にあるので、録っている間に入れ替えると、録音がどこにもつながらなくなる） */
export interface RestoreGate {
  /** いまは戻せないわけ（なければ null） */
  blockedBy: () => string | null;
  /** 戻している間、録音を始めさせない */
  hold: (held: boolean) => void;
  // 保存していない書きかけを確かめる（戻すと全部のウィンドウを読み込み直すので、控えに残らないものが消える）。ok なら入力は止めたまま
  confirmLeave: () => Promise<{ ok: false } | { ok: true; discard: () => Promise<void>; undo: () => Promise<void>; release: () => void }>;
}

export interface RestoreInUseDeps {
  core: Pick<CoreProcess, "call" | "replace">;
  gate: RestoreGate;
  /** 確かめのダイアログ（押したボタンの番号） */
  ask: (question: SheetQuestion) => Promise<number>;
  /** ターミナルなどから起動した Electron のアプリを止める */
  stopChildApps: () => Promise<unknown>;
}

/** 戻せなければそのわけを返す（やめた・戻したなら null） */
export async function restoreLatestBackup({ core, gate, ask, stopChildApps }: RestoreInUseDeps): Promise<string | null> {
  const before = gate.blockedBy();
  if (before) return before;
  // 控えの中身は、止める前に確かめる（止めてから使えないと分かると、作業だけが止まる）
  const offer = await core.call("restoreOffer");
  if (!offer) return "使える控えがありません";
  // 大きな控えは調べるのに何秒もかかるので、作業中の数は聞く直前に数える
  const chats = await core.call("runningChats");
  const { message, detail, label } = restoreInUseConfirm(offer.at, chats.length);
  if ((await ask({ message, detail, buttons: [label, "やめる"], defaultId: 1, cancelId: 1 })) !== 0) return null;
  const leave = await gate.confirmLeave();
  if (!leave.ok) return null;
  // 確かめている間に録音が始まることもある。先に始めさせないようにしてから見る（コアを止め終わるまで、まだ何秒かある）
  gate.hold(true);
  try {
    const after = gate.blockedBy();
    if (after) return after;
    const lingering = await core.call("lingeringWork").catch(() => 0);
    await stopChildApps();
    // 読み込み直すと答えが消えるので、「保存しない」と答えたものは入れ替える前に捨てる
    await leave.discard();
    const failed = await core.replace({ kind: "restore", name: offer.name }, shutdownLimitMs(lingering)).catch(async (e: unknown) => {
      await leave.undo();
      throw e;
    });
    if (failed !== null) await leave.undo();
    return failed;
  } finally {
    leave.release();
    gate.hold(false);
  }
}
