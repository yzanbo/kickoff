// プッシュの送り先の確かめの文と選択肢（純粋な関数。聞くのは pushTargetAsk.ts）
import type { PushDestination, PushTargetInfo } from "@shared/git/pushTarget";
import type { ChooseOptions } from "@/foundation/ui/kit/ask";

/**
 * 「コミットして同期」で、先にプルするか（遅れているときだけ）。送り先を同じ名前のブランチに直すときは、名前の違ういまの追いかけ先を取り込まない
 * （取り込むと、もう送らないと決めたブランチのコミットが混ざる）
 */
export const pullsBeforeSync = (behind: number, destination: PushDestination | undefined): boolean => behind > 0 && destination?.to !== "same_name";

/** 送り先を選ぶダイアログ（追いかけ先の名前がずれていなければ、聞かないので null）。sameNameOnly は PR を作る前（PR は同じ名前のブランチから作るので、いまの追いかけ先へ送っても作れない） */
export function pushTargetQuestion({ branch, target, several_remotes }: PushTargetInfo, { sameNameOnly = false } = {}): ChooseOptions<PushDestination["to"]> | null {
  if (target.kind !== "crossed") return null;
  const sameName = several_remotes ? `origin/${branch}` : branch;
  const upstream = several_remotes ? target.upstream : target.upstream_branch;
  const reason = `プッシュ先が、名前の違う「${upstream}」になっています。`;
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
