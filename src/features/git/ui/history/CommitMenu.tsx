import type { GitCommit } from "@shared/git/types";
import type { Placement } from "@/foundation/ui/lib/floating";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { menuGroups } from "@/foundation/ui/kit/menuParts";
import { commitBranches, commitInfoText, commitOpBlocked, isCurrentTip, mergeBlocked, shortHash } from "./commitMenuModel";
import type { CommitMenuActions } from "./useCommitMenuActions";
import type { HistoryDetail } from "./useHistoryDetail";

/**
 * 履歴のコミットの行・詳細の見出しの行の右クリックのメニュー。
 * チェックアウト ｜ ブランチ・タグを作る ｜ マージ・リベース ｜ チェリーピック・リバート ｜ リセット・メッセージを書き直す（いまのブランチの最新のコミットだけ） ｜ いまの作業場所と比べる・含まれているブランチ ｜ コピー ｜ GitHub で開く。
 * いまのブランチに意味のない項目は押せなくし、理由を乗せたときの説明に出す（ブランチのメニューと同じ決まり）
 */
export function CommitMenu({ at, commit, actions, detail, onClose }: { at: Placement; commit: GitCommit; actions: CommitMenuActions; detail: HistoryDetail; onClose: () => void }) {
  const { state } = actions;
  const short = shortHash(commit.hash);
  const current = state.current;
  const merge = mergeBlocked(state);
  const op = commitOpBlocked(state);
  const github = actions.githubUrl(commit.hash);
  return (
    <PopupMenu at={at} label={`コミット ${short} のメニュー`} onClose={onClose}>
      {menuGroups([
        [
          ...commitBranches(commit, state.refs).map((b) => (
            <MenuItem key={b.name} disabled={b.blocked !== null} title={b.blocked ?? undefined} onSelect={() => actions.checkoutBranch(b.name)}>
              {`「${b.name}」をチェックアウト…`}
            </MenuItem>
          )),
          <MenuItem key="detached" onSelect={() => actions.checkoutCommit(commit.hash)}>
            このコミットをチェックアウト（ブランチから外れる）…
          </MenuItem>,
        ],
        [
          <MenuItem key="branch" onSelect={() => actions.createBranch(commit.hash)}>
            ここから新しいブランチ…
          </MenuItem>,
          <MenuItem key="tag" onSelect={() => actions.createTag(commit.hash)}>
            ここに新しいタグ…
          </MenuItem>,
        ],
        [
          <MenuItem key="merge" disabled={merge !== null} title={merge ?? undefined} onSelect={() => actions.merge(commit.hash)}>
            {current ? `「${current}」にこのコミットまでをマージ…` : "このコミットまでをマージ…"}
          </MenuItem>,
          <MenuItem key="rebase" disabled={merge !== null} title={merge ?? undefined} onSelect={() => actions.rebase(commit.hash)}>
            {current ? `「${current}」をこのコミットの上にリベース…` : "このコミットの上にリベース…"}
          </MenuItem>,
        ],
        [
          <MenuItem key="pick" disabled={op !== null} title={op ?? "いまのブランチに、このコミットの変更だけを持ってきます"} onSelect={() => actions.cherryPick(commit.hash)}>
            チェリーピック…
          </MenuItem>,
          <MenuItem key="revert" disabled={op !== null} title={op ?? "このコミットの変更を打ち消すコミットを作ります"} onSelect={() => actions.revert(commit.hash)}>
            リバート…
          </MenuItem>,
        ],
        [
          <MenuItem key="reset" disabled={op !== null} title={op ?? "ソフト・混合・ハードから選びます"} onSelect={() => actions.reset(commit.hash)}>
            {current ? `「${current}」をここへリセット…` : "ここへリセット…"}
          </MenuItem>,
          isCurrentTip(commit, state) && (
            <MenuItem key="reword" disabled={op !== null} title={op ?? "このコミットのメッセージだけを書き直します（ステージしたファイルは入れません）"} onSelect={() => void actions.reword(commit)}>
              メッセージを書き直す…
            </MenuItem>
          ),
        ],
        [
          <MenuItem key="compare" title="このコミットのときと、コミットしていない変更も含むいまの手元の違いを、下の詳細に出します" onSelect={() => detail.compareWith({ from: commit, to: null })}>
            いまの作業場所と比べる
          </MenuItem>,
          <MenuItem key="contains" onSelect={() => void actions.showContains(commit)}>
            含まれているブランチ・タグ…
          </MenuItem>,
        ],
        [
          <MenuItem key="sha" onSelect={() => actions.copy(commit.hash)}>
            SHA をコピー
          </MenuItem>,
          <MenuItem key="short" onSelect={() => actions.copy(short)}>
            短い SHA をコピー
          </MenuItem>,
          <MenuItem key="subject" onSelect={() => actions.copy(commit.subject)}>
            件名をコピー
          </MenuItem>,
          <MenuItem key="message" onSelect={() => void actions.copyMessage(commit)}>
            メッセージ全体をコピー
          </MenuItem>,
          <MenuItem key="info" title="SHA・作者・日時・件名を 1 行ずつ" onSelect={() => actions.copy(commitInfoText(commit))}>
            情報をコピー
          </MenuItem>,
          <MenuItem key="patch" title="git format-patch の形でクリップボードに入れます" onSelect={() => void actions.copyPatch(commit.hash)}>
            パッチをコピー
          </MenuItem>,
        ],
        [
          github && (
            <MenuItem key="github" onSelect={() => actions.openGitHub(commit.hash)}>
              GitHub で開く
            </MenuItem>
          ),
        ],
      ])}
    </PopupMenu>
  );
}
