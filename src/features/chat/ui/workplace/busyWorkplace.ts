import { readSetting, writeSetting, type SettingValue } from "@/foundation/ui/storage";
import { choose, confirm } from "@/foundation/ui/kit/ask";
import { countBusyAt } from "@/foundation/ui/workplace/workplace";
import type { NewWorktree } from "@shared/foundation/worktreeBase";
import type { OnExistingBranch } from "@/foundation/ui/workplace/baseFieldModel";
import { askNewWorktree } from "@/foundation/ui/workplace/newWorktreeAsk";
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

const BUSY_TITLE = "この作業場所では、ほかのチャットが作業中です";

/** その作業場所で、ほかのチャット（except は数えない）が作業中か（送るときのいまの一覧で見る。サーバーの知らせで直っている） */
const isBusyAt = (projectId: number, path: string | null, except: number | undefined): boolean => countBusyAt(currentChats({ projectId }), path, except) > 0;

/**
 * ほかのチャットが作業中の作業場所へ送るとき、このまま送るか・新しいワークツリーで始めるかを決める（やめたら null）。
 * 既定（設定の「チャット」）を決めていれば聞かずにそれを返し、毎回聞くなら確かめのダイアログを出す（「次からはこれにする」を付ければ既定にする）
 */
async function chooseBusyWorkplaceAction(): Promise<Exclude<BusyWorkplaceAction, "ask"> | null> {
  const action = readSetting(storage.settings.busyWorkplaceAction);
  if (action !== "ask") return action;
  const picked = await choose({
    title: BUSY_TITLE,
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
 * ほかのチャット（except は数えない）が作業中でなければ聞かずに "here"。作業中なら chooseBusyWorkplaceAction で決め、新しいワークツリーならブランチの名前と元を聞く
 * （initialBranch は初めの名前。はじめの元は path のブランチ = 選んだ場所の続きから始める）。
 * 返すのは "here"（このまま）・NewWorktree（新しいワークツリーで）・null（やめた）
 */
export async function checkBusyWorkplace(
  projectId: number,
  path: string | null,
  { except, initialBranch, onExisting }: { except?: number; initialBranch?: string; onExisting: OnExistingBranch },
): Promise<"here" | NewWorktree | null> {
  if (!isBusyAt(projectId, path, except)) return "here";
  const action = await chooseBusyWorkplaceAction();
  if (action !== "worktree") return action;
  return askNewWorktree(projectId, { from: path, initial: initialBranch, onExisting });
}

/**
 * 決まったワークツリー path へ送る・移す前の確かめ（checkBusyWorkplace と違い、新しいワークツリーには替えない。そこにある変更の続きを頼むときのため）。
 * 送ってよければ true。ほかのチャットが作業中でない・既定が「このまま送る」なら聞かない。既定が「新しいワークツリーで始める」でも、替えずに聞く。
 * 既定にするチェックは出さない（ここで選んだ「このまま送る」が、ほかの場所で送るときの既定まで変えるため）
 */
export async function confirmBusyWorkplace(projectId: number, path: string, { except }: { except?: number } = {}): Promise<boolean> {
  if (!isBusyAt(projectId, path, except) || readSetting(storage.settings.busyWorkplaceAction) === "here") return true;
  const ok = await confirm({
    title: BUSY_TITLE,
    message: "同じファイルを書き換えると、作業がぶつかることがあります。作業が終わってから頼むか、ぶつからないと分かっているときだけ、このまま送ってください。",
    confirmLabel: "このまま送る",
  });
  return ok !== null;
}
