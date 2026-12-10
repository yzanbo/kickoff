import { readSetting, writeSetting, type SettingValue } from "@/foundation/ui/storage";
import { choose } from "@/foundation/ui/kit/ask";
import { countBusyAt } from "@/foundation/ui/workplace/workplace";
import { askNewWorktreeBranch } from "@/foundation/ui/workplace/WorkplacePicker";
import { storage } from "@/features/chat/ui/storage";
import { currentChats } from "@/features/chat/ui/store/knownChats";

/** ほかのチャットが作業中の作業場所へ新しいチャットを送るときの扱い（ask = 毎回聞く / here = このまま送る / worktree = 新しいワークツリーで始める） */
export const BUSY_WORKPLACE_ACTIONS = storage.settings.busyWorkplaceAction.choices;
export type BusyWorkplaceAction = SettingValue<typeof storage.settings.busyWorkplaceAction>;

export const BUSY_WORKPLACE_ACTION_LABELS: Record<BusyWorkplaceAction, string> = {
  ask: "毎回聞く",
  here: "このまま送る",
  worktree: "新しいワークツリーで始める",
};

/**
 * ほかのチャットが作業中の作業場所へ送るとき、このまま送るか・新しいワークツリーで始めるかを決める（やめたら null）。
 * 既定（設定の「チャット」）を決めていれば聞かずにそれを返し、毎回聞くなら確かめのダイアログを出す（「次からはこれにする」を付ければ既定にする）
 */
async function chooseBusyWorkplaceAction(): Promise<Exclude<BusyWorkplaceAction, "ask"> | null> {
  const action = readSetting(storage.settings.busyWorkplaceAction);
  if (action !== "ask") return action;
  const picked = await choose({
    title: "この作業場所では、ほかのチャットが作業中です",
    message: "同じファイルを書き換えると、作業がぶつかることがあります。新しいワークツリーで始めると、別のフォルダで並行して進められます。質問だけなど、ファイルを書き換えないチャットなら、このまま送っても大丈夫です。",
    choices: [
      { value: "here", label: "このまま送る" },
      { value: "worktree", label: "新しいワークツリーで始める", primary: true },
    ],
    remember: "次からはこれにする（設定の「チャット」で変えられます）",
  });
  if (!picked) return null;
  if (picked.remember) writeSetting(storage.settings.busyWorkplaceAction, picked.value);
  return picked.value;
}

/**
 * 作業場所 path（null = 本体）へ送る・移す前の確かめ（新しいチャットを送る・作業場所を移す・タスクの頼むボタンで同じ流れ）。
 * ほかのチャット（except は数えない）が作業中でなければ聞かずに "here"。作業中なら chooseBusyWorkplaceAction で決め、新しいワークツリーならブランチを聞く
 * （initialBranch はその初めの名前）。チャットの一覧は送るときのいまの一覧で見る（サーバーの知らせで直っている）。
 * 返すのは "here"（このまま）・{ branch }（新しいワークツリーで）・null（やめた）
 */
export async function checkBusyWorkplace(
  projectId: number,
  path: string | null,
  { except, initialBranch }: { except?: number; initialBranch?: string } = {},
): Promise<"here" | { branch: string } | null> {
  if (countBusyAt(currentChats({ projectId }), path, except) === 0) return "here";
  const action = await chooseBusyWorkplaceAction();
  if (action !== "worktree") return action;
  const branch = await askNewWorktreeBranch(projectId, initialBranch);
  return branch ? { branch } : null;
}
