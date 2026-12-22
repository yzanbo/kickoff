// ワークツリーを消す前に知らせる注意と、消す確認に添えるチェックの文（Mac の画面とスマホで同じ言葉・同じ決め方にする）
import type { WorktreeRemovalInfo } from "@shared/git/types";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import type { RunningTerminal } from "@shared/workplaceMove/types";
import type { WorktreeEnv } from "./envTypes";
import { countOrZero, lossUnknown, type WorktreeLoss } from "./loss";

/**
 * 消す前に知らせる注意（コミットしていない変更・プッシュしていないコミット・このブランチにしかないコミット）。
 * deleteBranch: "ask" はブランチも消すかをこれから選ぶ確認（まだプッシュしていないブランチも知らせる）、false ならブランチを残すので
 * このブランチにしかないコミットの注意は出さない
 */
export function removalNotes(info: Pick<WorktreeRemovalInfo, "changes" | "unpushed" | "only_here" | "has_remote" | "pushed" | "branch">, { deleteBranch }: { deleteBranch: boolean | "ask" }): string[] {
  return [
    info.changes > 0 && `コミットしていない変更が ${info.changes} ファイルあります。ワークツリーと一緒にゴミ箱へ移ります（${TRASH_KEEP_DAYS} 日は戻せます）。`,
    deleteBranch === "ask" && info.has_remote && info.branch && !info.pushed && "このブランチは、まだ GitHub にプッシュしていません。",
    info.has_remote && info.unpushed > 0 && `GitHub にプッシュしていないコミットが ${info.unpushed} 件あります。`,
    deleteBranch !== false && info.only_here > 0 && `このブランチにしかないコミットが ${info.only_here} 件あります。ブランチも消すと、これらのコミットもゴミ箱へ移ります（${TRASH_KEEP_DAYS} 日は戻せます）。`,
  ].filter((note): note is string => Boolean(note));
}

/**
 * 調べたもの（WorktreeLoss）から作る注意。文は removalNotes と同じで、数えられなかったときは 0 件とせずに知らせ、
 * ブランチから外れているときは残るブランチがないので、どのブランチにもないコミットも知らせる
 */
export function lossNotes(loss: WorktreeLoss, { deleteBranch }: { deleteBranch: boolean }): string[] {
  const unknown = lossUnknown(loss, deleteBranch);
  const [changes, unpushed, only_here] = [loss.changes, loss.unpushed, loss.only_here].map(countOrZero) as [number, number, number];
  return [
    ...(unknown === null ? [] : [`失うものがあるか調べられませんでした: ${unknown}`]),
    ...removalNotes({ changes, unpushed, only_here, has_remote: loss.has_remote, pushed: loss.pushed, branch: null }, { deleteBranch: deleteBranch && !loss.detached }),
    ...(loss.detached && only_here > 0 ? [`どのブランチにもないコミットが ${only_here} 件あります。ゴミ箱に控えを入れますが、${TRASH_KEEP_DAYS} 日を過ぎると戻せません。`] : []),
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
