// 使っている最中に、コアを止めて起こし直す（確かめる → 終了と同じ手順で止める → 起こし直す）。DB をいちばん新しい控えに入れ替える（IPC の core.restoreBackup）のと、そのまま起こし直す（core.rerun）
import type { CoreProcess } from "./coreProcess";
import type { SheetQuestion } from "./sheet";
import { shutdownLimitMs } from "./shutdownLimit";
import { rerunInUseConfirm, restoreInUseConfirm, type FailureConfirm } from "./startFailureDialog";

/** 止めて起こし直してよいか（会議の録音の行き先は DB にあるので、録っている間に入れ替えると、録音がどこにもつながらなくなる） */
export interface RestoreGate {
  /** いまは止められないわけ（なければ null） */
  blockedBy: () => string | null;
  /** 起こし直している間、録音を始めさせない */
  hold: (held: boolean) => void;
  // 保存していない書きかけを確かめる（起こし直すと全部のウィンドウを読み込み直すので、控えに残らないものが消える）。ok なら入力は止めたまま。action は、進むと何をするかの文
  confirmLeave: (action: string) => Promise<{ ok: false } | { ok: true; discard: () => Promise<void>; undo: () => Promise<void>; release: () => void }>;
}

export interface RestoreInUseDeps {
  core: Pick<CoreProcess, "call" | "replace" | "rerun">;
  gate: RestoreGate;
  /** 確かめのダイアログ（押したボタンの番号） */
  ask: (question: SheetQuestion) => Promise<number>;
  /** ターミナルなどから起動した Electron のアプリを止める */
  stopChildApps: () => Promise<unknown>;
}

/** いちばん新しい控えに戻す。戻せなければそのわけを返す（やめた・戻したなら null） */
export async function restoreLatestBackup(deps: RestoreInUseDeps): Promise<string | null> {
  const { core } = deps;
  const before = deps.gate.blockedBy();
  if (before) return before;
  // 控えの中身は、止める前に確かめる（止めてから使えないと分かると、作業だけが止まる）
  const offer = await core.call("restoreOffer");
  if (!offer) return "使える控えがありません";
  return stopInUse(deps, { action: "控えに戻します。", confirmOf: (chats) => restoreInUseConfirm(offer.at, chats), run: (limitMs) => core.replace({ kind: "restore", name: offer.name }, limitMs) });
}

/** DB はそのままで、コアを起動し直す。起動し直せなければそのわけを返す（やめた・起動し直したなら null） */
export async function rerunCore(deps: RestoreInUseDeps): Promise<string | null> {
  return deps.gate.blockedBy() ?? stopInUse(deps, { action: "Kickoff を起動し直します。", confirmOf: rerunInUseConfirm, run: (limitMs) => deps.core.rerun(limitMs) });
}

interface StopAct {
  /** 書きかけの確かめに出す、進むと何をするかの文 */
  action: string;
  confirmOf(runningChats: number): FailureConfirm;
  /** コアを止めて起こし直す（終わるのを待つ上限を受け取り、できなければそのわけを返す） */
  run(limitMs: number): Promise<string | null>;
}

/** 確かめてから、止めて起こし直す */
async function stopInUse({ core, gate, ask, stopChildApps }: RestoreInUseDeps, act: StopAct): Promise<string | null> {
  // 大きな控えは調べるのに何秒もかかるので、作業中の数は聞く直前に数える
  const chats = await core.call("runningChats");
  const { message, detail, label } = act.confirmOf(chats.length);
  if ((await ask({ message, detail, buttons: [label, "やめる"], defaultId: 1, cancelId: 1 })) !== 0) return null;
  const leave = await gate.confirmLeave(act.action);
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
    const failed = await act.run(shutdownLimitMs(lingering)).catch(async (e: unknown) => {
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
