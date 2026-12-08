// ワークツリーを消す流れ（画面から消す所はどれもここを通る: 消す確認・WorktreeBar の「片付ける」・PR の知らせ・マージのあとの片付け）。
// 決めたらすぐダイアログを閉じ、消している間と後片付けはトーストで見せる（removalToasts。失敗はダイアログ）
import type { WorktreeRemovalInfo } from "@shared/git/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import { errorMessage } from "@shared/foundation/errors";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { worktreesApi } from "@/features/worktrees/ui/api/worktrees";
import { alert, choose, confirm } from "@/foundation/ui/kit/ask";
import { thisWindowId } from "@/foundation/ui/navigation/windowId";
import { worktreesStore } from "@/foundation/ui/workplace/worktreesStore";
import { worktreeEnvOf } from "./envStore";
import { removalToasts } from "./removalToasts";
import { removalChecks } from "./worktreeEnvText";

/** すぐ済ませる手順で消せなかったときのダイアログの見出し */
const REMOVE_FAILED = "ワークツリーを消せませんでした";

/**
 * 消す前に知らせる注意（コミットしていない変更・プッシュしていないコミット・このブランチにしかないコミット）。
 * deleteBranch: "ask" はブランチも消すかをこれから選ぶ確認（まだプッシュしていないブランチも知らせる）、false ならブランチを残すので
 * このブランチにしかないコミットの注意は出さない
 */
export function removalNotes(info: WorktreeRemovalInfo, { deleteBranch }: { deleteBranch: boolean | "ask" }): string[] {
  return [
    info.changes > 0 && `コミットしていない変更が ${info.changes} ファイルあります。ワークツリーと一緒にゴミ箱へ移ります（${TRASH_KEEP_DAYS} 日は戻せます）。`,
    deleteBranch === "ask" && info.has_remote && info.branch && !info.pushed && "このブランチは、まだ GitHub にプッシュしていません。",
    info.has_remote && info.unpushed > 0 && `GitHub にプッシュしていないコミットが ${info.unpushed} 件あります。`,
    deleteBranch !== false && info.only_here > 0 && `このブランチにしかないコミットが ${info.only_here} 件あります。ブランチも消すと、これらのコミットもゴミ箱へ移ります（${TRASH_KEEP_DAYS} 日は戻せます）。`,
  ].filter((note): note is string => Boolean(note));
}

export interface RemoveWorktreeOptions {
  /** コミットしていない変更があっても消す（知らせたうえで消すとき） */
  force: boolean;
  deleteBranch: boolean;
  downVolumes: boolean;
  dropDbConnections: boolean;
  /** 中で開いている内蔵ターミナルも止める（止めたタブは terminal がどのウィンドウからも閉じる） */
  closeTerminals: boolean;
  /** 消したあと本体を最新にする（PR がマージされたあとの片付け。コアの後片付けで） */
  pullMain: boolean;
}

/**
 * 決めたあとの消す流れ（ダイアログはもう閉じている）: トースト「消しています…」を出して消し、すぐ済ませる手順が済んだら一覧を入れ直して、
 * 後片付けがあれば同じトーストで続け（後片付けの知らせはこのウィンドウの ID つきで届く）、なければ「消しました」にする。
 * 消せたらすぐ済ませる手順のあとの一覧を返す。消せなければトーストを閉じて理由をダイアログで出し、null（投げない）
 */
export async function removeWorktreeInBackground(projectId: number, path: string, name: string, opts: RemoveWorktreeOptions): Promise<GitWorktree[] | null> {
  const handle = removalToasts.begin(projectId, path, name);
  const result = await worktreesApi.removeWorktree(projectId, path, { ...opts, windowId: thisWindowId() }).catch((e: unknown) => {
    handle.failed(REMOVE_FAILED, errorMessage(e));
    // 途中まで進んだかもしれないので、一覧は取り直す
    worktreesStore.invalidate(projectId);
    return null;
  });
  if (!result) return null;
  worktreesStore.set(projectId, result.worktrees);
  worktreesStore.invalidate(projectId);
  handle.removed(result.cleanup_id);
  return result.worktrees;
}

/**
 * ワークツリーを消す（確かめてから）。消す前に、コミットしていない変更・プッシュしていないコミット・このブランチにしかないコミットを調べて知らせ、
 * 「ワークツリーだけ消す（ブランチは残す）」か「ブランチも消す」かを選んでもらう。このブランチにしかないコミットがあるのにブランチも消すときは、もう一度確かめる。
 * Kickoff が組の名前を割り当てたワークツリー（ワークツリーの実行環境）なら「コンテナとデータも消す」、このワークツリーの DB から作った
 * DB クライアントの接続があれば「この接続も消す」、中で内蔵ターミナルを開いていれば「開いているターミナルも閉じる」を、選んだ状態で添える。
 * 決めたらすぐ確認を閉じて removeWorktreeInBackground に渡し、すぐ済ませる手順が済んだら消した後の一覧を返す（やめた・消せなかったら null。理由はダイアログで出すので投げない）
 */
export async function confirmRemoveWorktree(projectId: number, worktree: Pick<GitWorktree, "path" | "branch">, label: string): Promise<GitWorktree[] | null> {
  const info = await worktreesApi.worktreeRemovalInfo(projectId, worktree.path).catch((e: unknown) => {
    void alert(REMOVE_FAILED, errorMessage(e));
    return null;
  });
  if (!info) return null;
  const notes = removalNotes(info, { deleteBranch: "ask" }).map((note) => `・${note}`);
  const message = [
    `${worktree.path} のフォルダをゴミ箱へ移します（${TRASH_KEEP_DAYS} 日は戻せます）。ここで作業していたチャットは、続きを本体で進めます。`,
    ...(info.branch ? [`ブランチ「${info.branch}」は、「ブランチも消す」を選ばなければ残ります。`] : []),
    ...(notes.length > 0 ? ["", "注意:", ...notes] : []),
  ].join("\n");
  // ブランチを消しても失うものがなければ「ブランチも消す」、あれば「ワークツリーだけ消す」をすすめる
  const safeToDeleteBranch = info.only_here === 0 && info.unpushed === 0;
  const choices: { value: "keep" | "both"; label: string; primary: boolean }[] = info.branch
    ? [
        { value: "keep", label: "ワークツリーだけ消す", primary: !safeToDeleteBranch },
        { value: "both", label: "ブランチも消す", primary: safeToDeleteBranch },
      ]
    : [{ value: "keep", label: "消す", primary: true }];
  const title = `ワークツリー「${label}」を消しますか？`;
  const { checks, read } = removalChecks(worktreeEnvOf(projectId, worktree.path), info.db_connections, info.terminals);
  const picked = checks.length
    ? await choose({ title, message, choices, checks })
    : await choose({ title, message, choices }).then((r) => r?.value ?? null).then((value) => value && { value, checked: [] });
  if (!picked) return null;
  const deleteBranch = picked.value === "both";
  if (deleteBranch && info.only_here > 0) {
    const ok = await confirm({
      title: `ブランチ「${info.branch}」も消しますか？`,
      message: `このブランチにしかないコミットが ${info.only_here} 件あります。ブランチを消すと、これらのコミットは ${TRASH_KEEP_DAYS} 日たつとゴミ箱から消え、戻せなくなります。`,
      confirmLabel: "コミットごと消す",
      danger: true,
    });
    if (!ok) return null;
  }
  // コミットしていない変更は、上で知らせたうえで消すので force で消す
  return removeWorktreeInBackground(projectId, worktree.path, label, { force: info.changes > 0, deleteBranch, ...read(picked.checked), pullMain: false });
}
