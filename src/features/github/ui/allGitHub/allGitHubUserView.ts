// 全 GitHub の画面を AI の get_user_view に説明する（userView の userViewAllViews に出す）: 見ている種類と、右に開いている issue・PR・CI の実行
import type { UserViewTab } from "@shared/userView/types";
import { readSetting } from "@/foundation/ui/storage";
import type { UserViewAllViewDescriber } from "@/features/userView/ui";
import { storage } from "@/features/github/ui/storage";
import { ALL_GITHUB_KIND_LABELS } from "@/features/github/ui/allGitHubKinds";
import { parseAllGitHubSelected } from "./allGitHubModel";

/** 説明（開いていなければ、見ている種類の一覧） */
export function describeAllGitHub(): UserViewTab {
  const kind = readSetting(storage.settings.allKind);
  const s = parseAllGitHubSelected(kind, readSetting(storage.settings.allSelected(kind)));
  if (!s) return { kind: "page", label: `${ALL_GITHUB_KIND_LABELS[kind]} の一覧` };
  if (s.kind === "ci") return { kind: "page", label: `CI の実行 ${s.runId}${s.jobId !== null ? ` のジョブ ${s.jobId}` : ""}`, project_id: s.projectId };
  return { kind: "github", item: { kind: s.kind, number: s.number }, project_id: s.projectId };
}

export const allGitHubUserView: UserViewAllViewDescriber = { id: "github", describe: describeAllGitHub };
