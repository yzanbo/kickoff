// リセットの確かめの計算: どのブランチからもたどれなくなるコミットの文（ゴミ箱に残ることと、残らないものも添える）
import type { GitResetPreview } from "@shared/git/types";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { commitListText } from "./commitSelectionModel";

/**
 * リセットで外れるコミットの文（なければ null = 添えない）。外れたコミットはゴミ箱に残り、戻すとそれを指すブランチができる。
 * ハードで捨てるコミットしていない変更はコミットではないので、ゴミ箱には残らない（取り違えないよう書き添える）
 */
export function resetLostText(preview: GitResetPreview): string | null {
  if (preview.lost === 0) return null;
  return [
    `どのブランチからもたどれなくなるコミットが ${preview.lost} 件あります。`,
    commitListText(preview.lost_commits, preview.lost),
    `これらは Kickoff のゴミ箱に ${TRASH_KEEP_DAYS} 日残り、「元に戻す」で、これらを指すブランチを作り直せます（ハードで捨てるコミットしていない変更は残りません）。`,
  ].join("\n");
}
