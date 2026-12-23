// プッシュのボタンの出し方と、送り先の確かめの文と選択肢（純粋な関数。聞くのは pushTargetAsk.ts）
import { trackingName } from "@shared/foundation/tracking";
import { NO_PUBLISH_REMOTE, pushBlockedBy, type PushDestination, type PushTargetInfo } from "@shared/git/pushTarget";
import type { GitStatus } from "@shared/git/types";
import type { ChooseOptions } from "@/foundation/ui/kit/ask";

/** 「変更」のプッシュのボタン（can = プッシュできる・publish = まだ公開していないので、はじめのプッシュが「公開」になる） */
export function pushButtonOf(status: Pick<Extract<GitStatus, { repo: true }>, "branch" | "upstream" | "publish_remote">): { can: boolean; publish: boolean } {
  const can = status.branch !== null && pushBlockedBy(status) === null;
  return { can, publish: can && status.upstream === null };
}

/**
 * 「コミットして同期」で、先にプルするか（遅れているときだけ）。送り先を同じ名前のブランチに直すときは、名前の違ういまの追いかけ先を取り込まない
 * （取り込むと、もう送らないと決めたブランチのコミットが混ざる）
 */
export const pullsBeforeSync = (behind: number, destination: PushDestination | undefined): boolean => behind > 0 && destination?.to !== "same_name";

/** 送り先を選ぶダイアログ（追いかけ先の名前がずれていなければ、聞かないので null。PR の前で同じ名前のブランチへ送れないときも、理由はコアの断りで出すので null）。sameNameOnly は PR を作る前（PR は同じ名前のブランチから作るので、いまの追いかけ先へ送っても作れない） */
export function pushTargetQuestion({ branch, target, several_remotes, publish_remote }: PushTargetInfo, { sameNameOnly = false } = {}): ChooseOptions<PushDestination["to"]> | null {
  if (target.kind !== "crossed") return null;
  const upstream = several_remotes ? target.upstream : target.upstream_branch;
  const reason = `プッシュ先が、名前の違う「${upstream}」になっています。`;
  if (publish_remote === null) {
    if (sameNameOnly) return null;
    return {
      title: `「${branch}」を「${upstream}」へプッシュしますか？`,
      message: `${reason}「${branch}」の変更が「${upstream}」に直接入ります。\n\n同じ名前のブランチへは送れません。${NO_PUBLISH_REMOTE}。`,
      choices: [{ value: "upstream", label: `${upstream} へプッシュ` }],
    };
  }
  const sameName = several_remotes ? trackingName({ remote: publish_remote, branch }) : branch;
  const same = { value: "same_name" as const, label: `${sameName} へプッシュ`, primary: true };
  if (sameNameOnly) {
    return {
      title: `「${branch}」を、同じ名前のブランチへプッシュしますか？`,
      message: `${reason}PR は同じ名前のブランチから作るので、「${sameName}」へプッシュし、次からのプッシュ先もそちらに直します。`,
      choices: [same],
    };
  }
  return {
    title: `「${branch}」をどこへプッシュしますか？`,
    message: `${reason}「${upstream}」を選ぶと、「${branch}」の変更が「${upstream}」に直接入ります。\n\n「${sameName}」を選ぶと、次からのプッシュ先もそちらに直します。`,
    choices: [{ value: "upstream", label: `${upstream} へプッシュ` }, same],
  };
}
