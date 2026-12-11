// ワークツリーの実行環境（ポートの範囲・組の名前）の画面の文。チップの説明・WorktreeBar・消す確認で同じ言葉にする
import type { RunningTerminal } from "@shared/workplaceMove/types";
import { worktreeSlotLabel, type WorktreeEnv } from "@shared/worktrees/envTypes";
import { closeTerminalsCheck, downVolumesCheck, dropConnectionsCheck, type RemovalCheck } from "@shared/worktrees/removal";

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
