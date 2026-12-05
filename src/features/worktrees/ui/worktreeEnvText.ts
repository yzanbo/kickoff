// ワークツリーの実行環境（ポートの帯・組の名前）の画面の文。チップの説明・WorktreeBar・消す確認で同じ言葉にする
import type { RunningTerminal } from "@shared/workplaceMove/types";
import { worktreeSlotLabel, type WorktreeEnv } from "@shared/worktrees/envTypes";

/** 消すときに一緒に消せる組の名前（Kickoff が割り当てたものだけ。本体と同じ組の名前のままなら空 = 選ばせない） */
const removableComposeNames = (env: WorktreeEnv | null): string[] => env?.compose_names.map((n) => n.name) ?? [];

/** 消す確認に添えるチェック（初めは選んだ状態） */
interface RemovalCheck {
  label: string;
  initial: boolean;
  help: (checked: boolean) => string;
}

/** 消す確認のチェック「コンテナとデータも消す」（組の名前がなければ null） */
export function downVolumesCheck(env: WorktreeEnv | null): RemovalCheck | null {
  const names = removableComposeNames(env);
  if (names.length === 0) return null;
  return {
    label: "コンテナとデータも消す",
    initial: true,
    help: (checked) =>
      checked
        ? `docker compose down -v で、${names.join("・")} のコンテナとボリューム（DB のデータなど）を消します`
        : `${names.join("・")} のコンテナとボリュームは残ります（ポートの帯は空くので、あとで別のワークツリーが同じ番号を使うことがあります）`,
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

/** 消す確認のチェックの並び（「コンテナとデータも消す」「この接続も消す」「開いているターミナルも閉じる」のうちあるもの）と、選んだ状態を API の項目に戻す関数 */
export function removalChecks(env: WorktreeEnv | null, connections: { name: string }[], terminals: RunningTerminal[]) {
  const volumes = downVolumesCheck(env);
  const drop = dropConnectionsCheck(connections);
  const close = closeTerminalsCheck(terminals);
  const checks = [volumes, drop, close].filter((c): c is RemovalCheck => c !== null);
  const pick = (check: RemovalCheck | null, checked: boolean[], none: boolean) => (check ? (checked[checks.indexOf(check)] ?? false) : none);
  const read = (checked: boolean[]) => ({
    downVolumes: pick(volumes, checked, false),
    dropDbConnections: pick(drop, checked, false),
    // 確かめたあとに開いたターミナルは、確認に出していなくても閉じる（コアの既定と同じ。残すとゴミ箱の中で動き続ける）
    closeTerminals: pick(close, checked, true),
  });
  return { checks, read };
}

/** ブラウザで開くときの表記（http:// を外す） */
export const appAddress = (env: WorktreeEnv) => env.app_url?.replace(/^https?:\/\//, "") ?? null;

/** チップの説明に添える行（アプリの URL と対応表。分けられないときはその理由） */
export function worktreeEnvLines(env: WorktreeEnv | null): string[] {
  if (!env) return [];
  if (env.blocked) return [`ポートは本体と同じです: ${env.blocked}`];
  const address = appAddress(env);
  return [
    ...(address ? [`アプリ ${address}`] : []),
    ...env.slots.filter((s) => s.kind === "docker").map(worktreeSlotLabel),
    ...(env.issues.length > 0 ? [`整えきれていない所が ${env.issues.length} 件あります`] : []),
  ];
}
