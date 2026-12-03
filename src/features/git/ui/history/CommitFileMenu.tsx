import type { GitCommit, GitFileChange } from "@shared/git/types";
import type { Placement } from "@/foundation/ui/lib/floating";
import { baseName } from "@/foundation/ui/lib/format";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { menuGroups } from "@/foundation/ui/kit/menuParts";
import { useQuery } from "@/foundation/ui/query";
import { PathMenuItems } from "@/features/files/ui";
import type { CommitMenuActions } from "./useCommitMenuActions";

/** コミットのファイルの右クリックで開いたもの（どのコミットの、どのファイルか） */
export interface CommitFileTarget {
  commit: GitCommit;
  file: GitFileChange;
}

/**
 * 履歴のコミットの詳細のファイル（「変更」の木・一覧と「コミット」の変わったファイル）の右クリックのメニュー。
 * いまのファイルを開く ｜ このコミットの版に戻す・この変更を取り消す ｜ このファイルのパッチをコピー ｜ 外のアプリとパスのコピー（files と同じ項目）。
 * いま作業場所にないファイルは、開く項目を押せなくし、外のアプリの項目を出さない
 */
export function CommitFileMenu({ at, target, actions, onClose }: { at: Placement; target: CommitFileTarget; actions: CommitMenuActions; onClose: () => void }) {
  const { commit, file } = target;
  // メニューを開くたびに確かめる（戻す・消すのあとで変わるため。確かめている間は、ないものとして扱う）
  const exists = useQuery(["CommitFileMenu.exists", actions.root, file.path], () => actions.fileExists(file.path)).data ?? false;
  const missing = exists ? undefined : "いまの作業場所にはありません";
  return (
    <PopupMenu at={at} label={`「${baseName(file.path)}」のメニュー`} onClose={onClose}>
      {menuGroups([
        [
          <MenuItem key="open" disabled={!exists} title={missing ?? "作業場所のいまの中身を、ツールパネルのファイルで開きます"} onSelect={() => actions.openCurrent(file.path)}>
            いまのファイルを開く
          </MenuItem>,
        ],
        [
          <MenuItem key="commit" title="作業場所のファイルを、このコミットのときの中身にします" onSelect={() => void actions.restoreFile(commit, file, "commit")}>
            このコミットの版に戻す…
          </MenuItem>,
          <MenuItem key="parent" title="作業場所のファイルを、このコミットの 1 つ前の中身にします" onSelect={() => void actions.restoreFile(commit, file, "parent")}>
            この変更を取り消す…
          </MenuItem>,
        ],
        [
          <MenuItem key="patch" onSelect={() => void actions.copyPatch(commit.hash, file)}>
            このファイルのパッチをコピー
          </MenuItem>,
        ],
      ])}
      {actions.root && (
        <>
          <div className="menu-separator" role="separator" />
          {/* いまないファイルは外のアプリで開けないので、パスのコピーだけにする */}
          <PathMenuItems root={actions.root} paths={[file.path]} external={exists} />
        </>
      )}
    </PopupMenu>
  );
}
