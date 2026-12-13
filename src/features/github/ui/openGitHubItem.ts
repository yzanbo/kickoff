// ツールパネルの GitHub で issue・PR を開く（チャットの見出し・ボードのカードのチップは行き先 githubItem で、本文のリンクは直に呼ぶ）
import type { GitHubKind } from "@shared/chat/types";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";
import type { GitHubItemRef } from "./githubLinks";
import { openToolView } from "@/features/projects/ui";

/** GitHub の画面で開いているものをその issue・PR にする（一覧を issue｜PR のその種類にし、中身にそれを出す。ツールパネルとチャットの右の欄で同じ値） */
export function selectGitHubItem(projectId: number, link: GitHubItemRef) {
  writeSetting(storage.settings.filters(projectId), { ...readSetting(storage.settings.filters(projectId)), kind: link.kind });
  writeSetting(storage.settings.selected(projectId), `${link.kind}:${link.number}`);
}

/** 保存した開いているもの（「issue:12」「pr:5」）を読む（読めなければ null） */
export function parseGitHubSelected(text: string): { kind: GitHubKind; number: number } | null {
  const m = /^(issue|pr):(\d+)$/.exec(text);
  return m ? { kind: m[1] as GitHubKind, number: Number(m[2]) } : null;
}

/**
 * GitHub の画面で、その issue・PR を開く（開いているものは設定で共有するので、選んでから画面を開く）。
 * 画面の開き方は openView（省けばツールパネル。⌘K・AI のツールはツールバーのアイコンと同じ所・画面だけの別ウィンドウを渡す）
 */
export function openGitHubItem(projectId: number, link: GitHubItemRef, openView: () => void = () => openToolView(projectId, "github")) {
  selectGitHubItem(projectId, link);
  openView();
}
