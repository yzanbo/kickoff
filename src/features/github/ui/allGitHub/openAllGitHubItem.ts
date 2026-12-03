// 全 GitHub の右で issue・PR を開く（右の中身の中のこのリポジトリの #番号・結び付いた PR を押したとき。ツールパネルの GitHub で開くのは openGitHubItem.ts）
import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/github/ui/storage";
import type { GitHubItemRef } from "@/features/github/ui/githubLinks";
import { allGitHubSelectedText } from "./allGitHubModel";

/**
 * 全 GitHub の開いているものをその issue・PR にする（画面は移らない。種類が違えば種類も切り替え、その種類の開いているものとして覚える）。
 * ツールパネルの GitHub の開いているもの（github:selected）は変えない
 */
export function openAllGitHubItem(projectId: number, ref: GitHubItemRef) {
  writeSetting(storage.settings.allSelected(ref.kind), allGitHubSelectedText({ kind: ref.kind, projectId, number: ref.number }));
  writeSetting(storage.settings.allKind, ref.kind);
}
