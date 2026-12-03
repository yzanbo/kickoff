// 全 Docker の画面を AI の get_user_view に説明する（userView の userViewAllViews に出す）: 右に出しているログ。
// ログは画面の部品の state で保存しないので、部品が描いている間だけここに写す（閉じたら外す）
import { useEffect } from "react";
import type { UserViewTab } from "@shared/userView/types";
import { createCell } from "@/foundation/ui/store";
import type { UserViewAllViewDescriber } from "@/features/userView/ui";

/** 右に出しているログ（compose はプロジェクトの compose の名前、outside は Kickoff の外のコンテナの名前） */
export type AllDockerShownLogs = { kind: "compose"; projectId: number; compose: string } | { kind: "outside"; name: string };

const shown = createCell<AllDockerShownLogs | null>(null);

/** 右に出しているログを写す（全 Docker の画面の hook が呼ぶ。画面を閉じたら外す。描くたびに新しい値が来るので、中身が変わったときだけ写し直す） */
export function useShareAllDockerLogs(logs: AllDockerShownLogs | null) {
  const key = JSON.stringify(logs);
  useEffect(() => {
    shown.set(JSON.parse(key) as AllDockerShownLogs | null);
    return () => shown.set(null);
  }, [key]);
}

/** 説明（ログを出していなければ null = 一覧） */
export function describeAllDocker(): UserViewTab | null {
  const logs = shown.get();
  if (!logs) return null;
  // Kickoff の外のコンテナはどのプロジェクトにも属さないので project_id を付けない
  return logs.kind === "compose" ? { kind: "page", label: `compose「${logs.compose}」のログ`, project_id: logs.projectId } : { kind: "page", label: `Kickoff の外のコンテナ「${logs.name}」のログ` };
}

export const allDockerUserView: UserViewAllViewDescriber = { id: "docker", describe: describeAllDocker };
