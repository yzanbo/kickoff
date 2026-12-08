// ワークツリーを消している間のトーストの文・後片付けの失敗と次の起動の「できなかった」のダイアログの文・どのウィンドウに出すか（純粋な関数）
import { WORKTREE_CLEANUP_STEP_LABELS, type WorktreeCleanupError, type WorktreeCleanupEvent, type WorktreeCleanupLeftover, type WorktreeCleanupStep } from "@shared/worktrees/cleanup";
import { baseName } from "@/foundation/ui/lib/format";

/** トーストとダイアログで呼ぶワークツリーの名前（ブランチ。ブランチのないワークツリーはフォルダの名前） */
export const cleanupName = (branch: string | null, path: string): string => branch ?? baseName(path);

/** すぐ済ませる手順（確かめ → ゴミ箱へ移す → チャットを本体へ）の間 */
export const removingText = (name: string) => `ワークツリー「${name}」を消しています…`;

/** 後片付けがなく、すぐ済ませる手順で済んだ */
export const removedText = (name: string) => `ワークツリー「${name}」を消しました`;

/** 割合 0〜1 の表記（「（40%）」。切り捨てるので、写し終える前に 100% と出さない） */
const percentText = (ratio: number) => `（${Math.floor(ratio * 100)}%）`;

/** 後片付けの間（外付けのディスクから写す手順だけ、写した割合を出す） */
export function cleanupBusyText(name: string, step: WorktreeCleanupStep | null, progress: number | null): string {
  if (step !== "trash_copy") return `ワークツリー「${name}」の後片付けをしています…`;
  return `ワークツリー「${name}」をゴミ箱へ移しています…${progress === null ? "" : percentText(progress)}`;
}

/** ゴミ箱から外付けのディスクへ写し直している間 */
export const restoreText = (label: string, progress: number) => `「${label}」をゴミ箱から戻しています…${percentText(progress)}`;

/** 失敗した手順ごとのダイアログの見出し（1 つだけ失敗したとき） */
const FAILED_TITLES: Record<WorktreeCleanupStep, string> = {
  docker: "コンテナとデータを消せませんでした",
  remote: "リモートのブランチを消せませんでした",
  pull: "本体を最新にできませんでした",
  trash_copy: "ゴミ箱へ写せませんでした",
};

/** 手順ごとの、あとから自分で済ませる方法（ダイアログの末尾） */
const STEP_HINTS: Record<WorktreeCleanupStep, string> = {
  docker: "コンテナとデータは、Docker の画面から消せます。",
  remote: "リモートのブランチは、GitHub から消せます。",
  pull: "本体を最新にするには、本体の手元の変更を片付けてから、本体のフォルダで git pull を流してください。",
  trash_copy: "フォルダは外付けのディスクに残したままです。ゴミ箱から戻せます。",
};

/** 前の終了で打ち切った手順の、あとから済ませる方法（pull は失敗でなく時間切れなので、手元の変更を片付ける案内は出さない） */
const LEFTOVER_HINTS: Record<WorktreeCleanupStep, string> = { ...STEP_HINTS, pull: "本体を最新にするには、本体のフォルダで git pull を流してください。" };

/** 手順の並びの順の、その手順のあとから済ませる方法 */
const hintsOf = (steps: readonly WorktreeCleanupStep[], hints = STEP_HINTS): string[] =>
  (Object.keys(hints) as WorktreeCleanupStep[]).filter((s) => steps.includes(s)).map((s) => hints[s]);

/** 後片付けが失敗したときのダイアログ（ワークツリーは消えている。できなかった手順と理由と、あとから済ませる方法） */
export function cleanupFailure(name: string, errors: readonly WorktreeCleanupError[]): { title: string; message: string } {
  const title = errors.length === 1 ? FAILED_TITLES[errors[0].step] : "ワークツリーの後片付けの一部ができませんでした";
  const message = [
    `ワークツリー「${name}」は消しましたが、後片付けのうち次のことができませんでした。`,
    "",
    ...errors.map((e) => `・${WORKTREE_CLEANUP_STEP_LABELS[e.step]}: ${e.message}`),
    "",
    ...hintsOf(errors.map((e) => e.step)),
  ].join("\n");
  return { title, message };
}

/** つなぎ直したときには、もう終わっていた後片付け（切れていた間に済んだか失敗したかは分からないので、「片付けました」とは言わない） */
export const cleanupUnknownText = (name: string) => `ワークツリー「${name}」の後片付けは終わりました（接続が切れていた間に終わったため、結果は分かりません）`;

/** 後片付けの知らせを、トーストでどう見せるか（busy = 回る印のまま文を替える / done = 済んだ文を少しの間 / failed = トーストを閉じてダイアログ） */
export type CleanupView = { kind: "busy"; text: string } | { kind: "done"; text: string } | ({ kind: "failed" } & ReturnType<typeof cleanupFailure>);

export function cleanupView(e: WorktreeCleanupEvent, name: string): CleanupView {
  switch (e.state) {
    case "removed":
      return { kind: "done", text: removedText(name) };
    case "started":
      return { kind: "busy", text: cleanupBusyText(name, null, null) };
    case "progress":
      return { kind: "busy", text: cleanupBusyText(name, e.step, e.progress) };
    case "done":
      return { kind: "done", text: `ワークツリー「${name}」を片付けました` };
    case "failed":
      return { kind: "failed", ...cleanupFailure(name, e.errors) };
  }
}

/** 前の終了で打ち切った後片付けのダイアログ（ワークツリーごとに、できなかった手順。あとから済ませる方法は最後にまとめる） */
export function leftoversDialog(leftovers: readonly WorktreeCleanupLeftover[]): { title: string; message: string } {
  const blocks = leftovers.map((l) => [`ワークツリー「${cleanupName(l.branch, l.path)}」`, ...l.steps.map((s) => `・${WORKTREE_CLEANUP_STEP_LABELS[s]}`)].join("\n"));
  return {
    title: "前回の終了で、ワークツリーの後片付けが終わりませんでした",
    message: ["終了するときに待ちきれず、消したワークツリーの後片付けのうち次のことができませんでした。", "", ...blocks, "", ...hintsOf(leftovers.flatMap((l) => l.steps), LEFTOVER_HINTS)].join("\n"),
  };
}

/**
 * 後片付けの知らせを、このウィンドウに出すか（頼んだウィンドウ = 自分の ID なら出す。メインのウィンドウは、頼んだウィンドウがない（AI の後始末 = null）・頼んだウィンドウを閉じていたときにも出す。
 * どの知らせも、開いているウィンドウのどれか 1 つだけが出す）
 */
export function showsHere(requestedBy: string | null, here: { id: string; main: boolean }, isOpen: (id: string) => boolean): boolean {
  if (requestedBy === here.id) return true;
  if (!here.main) return false;
  return requestedBy === null || !isOpen(requestedBy);
}
