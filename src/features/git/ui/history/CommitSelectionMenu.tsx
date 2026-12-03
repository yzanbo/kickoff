import type { GitCommit } from "@shared/git/types";
import type { Placement } from "@/foundation/ui/lib/floating";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { menuGroups } from "@/foundation/ui/kit/menuParts";
import { commitOpBlocked } from "./commitMenuModel";
import type { CommitMenuActions } from "./useCommitMenuActions";
import type { HistoryDetail } from "./useHistoryDetail";
import { compareOfPair } from "./commitDetailModel";

/**
 * 履歴の表でいくつか選んだコミットの、選んだ行の右クリックのメニュー（commits は表の並び = 新しい順）。
 * 選んだすべてに効く項目だけ: チェリーピック（古い順）・リバート（新しい順） ｜ SHA・パッチのコピー ｜ 2 つのときだけ、2 つを比べる（古い方 → 新しい方）。
 * チェックアウト・リセット・ブランチ・タグ・マージ・リベースなど 1 つにしか意味のない項目は出さない
 */
export function CommitSelectionMenu({ at, commits, actions, detail, onClose }: { at: Placement; commits: GitCommit[]; actions: CommitMenuActions; detail: HistoryDetail; onClose: () => void }) {
  const [newer, older] = commits;
  const op = commitOpBlocked(actions.state);
  const count = commits.length;
  return (
    <PopupMenu at={at} label={`選んだ ${count} 件のコミットのメニュー`} onClose={onClose}>
      {menuGroups([
        [
          <MenuItem key="pick" disabled={op !== null} title={op ?? "いまのブランチに、選んだコミットの変更だけを古い順に持ってきます"} onSelect={() => actions.pickMany("cherry_pick", commits)}>
            {`${count} 件をチェリーピック…`}
          </MenuItem>,
          <MenuItem key="revert" disabled={op !== null} title={op ?? "選んだコミットの変更を打ち消すコミットを、新しい順に作ります"} onSelect={() => actions.pickMany("revert", commits)}>
            {`${count} 件をリバート…`}
          </MenuItem>,
        ],
        [
          <MenuItem key="sha" title="表の並び（新しい順）で 1 行ずつ" onSelect={() => actions.copyHashes(commits)}>
            {`${count} 件の SHA をコピー`}
          </MenuItem>,
          <MenuItem key="patch" title="古い順につなげて、git format-patch の形でクリップボードに入れます" onSelect={() => void actions.copyPatches(commits)}>
            {`${count} 件のパッチをコピー`}
          </MenuItem>,
        ],
        [
          count === 2 && (
            <MenuItem key="compare" title="古い方から新しい方への違いを、下の詳細に出します" onSelect={() => detail.compareWith(compareOfPair([newer, older]))}>
              選んだ 2 つのコミットを比べる
            </MenuItem>
          ),
        ],
      ])}
    </PopupMenu>
  );
}
