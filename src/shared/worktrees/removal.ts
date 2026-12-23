// ワークツリーを消す前に知らせる注意と、消す確認に添えるチェックの文（Mac の画面とスマホで同じ言葉・同じ決め方にする）
import { movingFromNote } from "@shared/chat/chatLive";
import type { WorktreeRemovalInfo } from "@shared/git/types";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import type { RunningTerminal } from "@shared/workplaceMove/types";
import type { WorktreeEnv } from "./envTypes";
import { countOrZero, lossUnknown, type WorktreeLoss } from "./loss";

/** ブランチから外れたワークツリーの、どのブランチにもないコミットの注意 */
const detachedNote = (count: number) => `どのブランチにもないコミットが ${count} 件あります。ゴミ箱に控えを入れますが、${TRASH_KEEP_DAYS} 日を過ぎると戻せません。`;

/** 失うものを数えられなかったので、気をつけて消してもらうか（コミットは、失いうる消し方のときだけ） */
export const removalUnknown = (info: Pick<WorktreeRemovalInfo, "changes_unknown" | "commits_unknown" | "branch">, deleteBranch: boolean | "ask"): boolean =>
  info.changes_unknown || (info.commits_unknown && (deleteBranch !== false || info.branch === null));

/** 消すのに force が要るか（変更がある・あるか分からない。どちらも確認の注意で知らせたうえで消す） */
export const removalNeedsForce = (info: Pick<WorktreeRemovalInfo, "changes" | "changes_unknown">): boolean => info.changes > 0 || info.changes_unknown;

/**
 * 消す前に知らせる注意（調べられなかったこと・コミットしていない変更・プッシュしていないコミット・このブランチにしかないコミット・どのブランチにもないコミット・移る予約の元に選ばれていて消せないブランチ）。
 * deleteBranch: "ask" はブランチも消すかをこれから選ぶ確認（まだプッシュしていないブランチも知らせる）、false ならブランチを残すので
 * このブランチにしかないコミットの注意は出さない
 */
export function removalNotes(info: Omit<WorktreeRemovalInfo, "db_connections" | "terminals">, { deleteBranch }: { deleteBranch: boolean | "ask" }): string[] {
  return [
    removalUnknown(info, deleteBranch) && `失うものがあるか調べられませんでした。変更が残っていても、${TRASH_KEEP_DAYS} 日を過ぎると戻せません。`,
    info.changes > 0 && `コミットしていない変更が ${info.changes} ファイルあります。ワークツリーと一緒にゴミ箱へ移ります（${TRASH_KEEP_DAYS} 日は戻せます）。`,
    deleteBranch === "ask" && info.has_remote && info.branch && !info.pushed && "このブランチは、まだ GitHub にプッシュしていません。",
    info.has_remote && info.unpushed > 0 && `GitHub にプッシュしていないコミットが ${info.unpushed} 件あります。`,
    deleteBranch !== false && info.only_here > 0 && `このブランチにしかないコミットが ${info.only_here} 件あります。ブランチも消すと、これらのコミットもゴミ箱へ移ります（${TRASH_KEEP_DAYS} 日は戻せます）。`,
    deleteBranch !== false && info.branch !== null && info.moving_from !== null && `${movingFromNote(info.branch, info.moving_from)}。`,
    info.detached_commits > 0 && detachedNote(info.detached_commits),
  ].filter((note): note is string => Boolean(note));
}

/**
 * 調べたもの（WorktreeLoss）から作る注意。文は removalNotes と同じで、数えられなかったときは理由も添える
 */
export function lossNotes(loss: WorktreeLoss, { deleteBranch }: { deleteBranch: boolean }): string[] {
  const unknown = lossUnknown(loss, deleteBranch);
  const [changes, unpushed, only_here] = [loss.changes, loss.unpushed, loss.only_here].map(countOrZero) as [number, number, number];
  return [
    ...(unknown === null ? [] : [`失うものがあるか調べられませんでした: ${unknown}`]),
    ...removalNotes(
      { changes, unpushed, only_here, detached_commits: loss.detached ? only_here : 0, has_remote: loss.has_remote, pushed: loss.pushed, branch: null, moving_from: null, changes_unknown: false, commits_unknown: false },
      { deleteBranch: deleteBranch && !loss.detached },
    ),
  ];
}

/** 消すときに一緒に消せる組の名前（Kickoff が割り当てたものだけ。本体と同じ組の名前のままなら空 = 選ばせない） */
const removableComposeNames = (env: WorktreeEnv | null): string[] => env?.compose_names.map((n) => n.name) ?? [];

/** 消す確認に添えるチェック（初めは選んだ状態） */
export interface RemovalCheck {
  label: string;
  initial: boolean;
  help: (checked: boolean) => string;
}

/** 消す確認のチェック「コンテナとデータも消す」（組の名前がなければ null） */
export const downVolumesCheck = (env: WorktreeEnv | null): RemovalCheck | null => composeDownCheck(removableComposeNames(env));

/** 組の名前から作る「コンテナとデータも消す」（名前がなければ null） */
export function composeDownCheck(names: readonly string[]): RemovalCheck | null {
  if (names.length === 0) return null;
  return {
    label: "コンテナとデータも消す",
    initial: true,
    help: (checked) =>
      checked
        ? `docker compose down -v で、${names.join("・")} のコンテナとボリューム（DB のデータなど）を消します`
        : `${names.join("・")} のコンテナとボリュームは残ります（ポートの範囲は空くので、あとで別のワークツリーが同じ番号を使うことがあります）`,
  };
}

/** 消す確認のチェック「この接続も消す」（Docker の画面の「DB で開く」でこのワークツリーの DB から作った接続。なければ null） */
export function dropConnectionsCheck(connections: { name: string }[]): RemovalCheck | null {
  if (connections.length === 0) return null;
  const names = connections.map((c) => `「${c.name}」`).join("・");
  return {
    label: connections.length > 1 ? `この接続も消す（${connections.length} 件）` : "この接続も消す",
    initial: true,
    help: (checked) =>
      checked ? `このワークツリーの DB を開いていた DB クライアントの接続 ${names} を消します` : `DB クライアントの接続 ${names} は残ります（ワークツリーを消すと、つなぐ先の DB はなくなります）`,
  };
}

/** 名前に添えるコマンドの例の数（多ければ「など」） */
const TERMINAL_EXAMPLES = 2;

/**
 * 消す確認のチェック「開いているターミナル n 個も閉じる（npm run dev など）」（そのワークツリーの中で開いている内蔵ターミナル。なければ null）。
 * フォルダはゴミ箱へ移るので、残すと中のサーバーがゴミ箱の中で動き続けてポートも使ったままになる。なので初めから選んでおく
 */
export function closeTerminalsCheck(terminals: RunningTerminal[]): RemovalCheck | null {
  if (terminals.length === 0) return null;
  const examples = [...new Set(terminals.map((t) => t.command ?? t.title))];
  const shown = examples.slice(0, TERMINAL_EXAMPLES).join("・");
  return {
    label: `開いているターミナル ${terminals.length} 個も閉じる（${shown}${examples.length > TERMINAL_EXAMPLES ? " など" : ""}）`,
    initial: true,
    help: (checked) =>
      checked
        ? "中で動いているコマンド（開発サーバーなど）を止めて、タブを閉じます"
        : "ターミナルは残ります（フォルダはゴミ箱へ移るので、中で動いているサーバーはゴミ箱の中で動き続け、ポートも使ったままになります）",
  };
}
