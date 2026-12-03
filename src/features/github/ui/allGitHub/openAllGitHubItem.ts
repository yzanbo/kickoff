// 全 GitHub の右で issue・PR を開く（右の中身の中のこのリポジトリの #番号・結び付いた PR を押したとき。右サイドバーの GitHub で開くのは openGitHubItem.ts）
import type { GitHubLink } from "@shared/chat/types";
import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/github/ui/storage";
import { allGitHubSelectedText } from "./allGitHubModel";

/**
 * 全 GitHub の開いているものをその issue・PR にする（画面は移らない。種類が違えば種類も切り替え、その種類の開いているものとして覚える）。
 * 右サイドバーの GitHub の開いているもの（github:selected）は変えない
 */
export function openAllGitHubItem(projectId: number, ref: Pick<GitHubLink, "kind" | "number">) {
  writeSetting(storage.settings.allSelected(ref.kind), allGitHubSelectedText({ kind: ref.kind, projectId, number: ref.number }));
  writeSetting(storage.settings.allKind, ref.kind);
}
