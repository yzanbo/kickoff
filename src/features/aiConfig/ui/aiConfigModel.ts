// AI の設定タブの画面の文言・確認ダイアログ・表示中の状態（get_user_view 用）の純粋モデル
import {
  AI_CONFIG_EFFECT_LABELS,
  type AiConfigEffect,
  type AiConfigEntry,
  type AiConfigFileContent,
  type AiConfigSaveResult,
  type AiConfigScope,
  type AiConfigSymlink,
} from "@shared/aiConfig/types";
import { PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import type { UserViewSelection } from "@shared/userView/types";
import type { ServerEvent } from "@/foundation/ui/api/events";
import { createCell } from "@/foundation/ui/store";

/** 保存成功後のファイル情報（本文・hash・空スキル判定）を更新する */
function nextSavedFile(prev: AiConfigFileContent, res: AiConfigSaveResult): AiConfigFileContent {
  return { ...prev, content: res.content, hash: res.hash, is_empty_skill: prev.path.endsWith("/SKILL.md") && res.content.trim().length === 0 };
}

/**
 * 保存したあとの保存の元・書いている文・編集の部品を作り直すか。sent は送った文、typed は保存が済んだときに書いてある文。
 * 保存している間に書き足していたら、書き足した文を残す。そのときコアがほかの変更と合わせていたら（res.content が送った文と違う）、
 * 保存の元は送った文と前の指紋のままにして、次の保存でもう一度合わせてもらう（合わせた分を、書いた文で消さないため）
 */
export function afterSave(prev: AiConfigFileContent, sent: string, typed: string, res: AiConfigSaveResult): { file: AiConfigFileContent; draft: string; remount: boolean } {
  const file = nextSavedFile(prev, res);
  if (typed === sent) return { file, draft: res.content, remount: res.content !== sent };
  return { file: res.content === sent ? file : { ...prev, content: sent }, draft: typed, remount: false };
}

/** 一覧の再読み込みが必要なチャット関連 SSE か（自プロジェクトのチャット更新・ツール結果だけ） */
export function shouldReloadOnChatEvent(projectId: number, e: ServerEvent<"chat" | "chat_event">): boolean {
  if (e.type === "chat") return e.chat.project_id === projectId;
  return e.project_id === projectId && e.event.type === "tool_result";
}

/** 行に「作る」ボタンを出せるか（削除済み「その他」は元のリンク先の記憶があるときだけ作り直せる） */
export function canCreateEntry(
  entry: Pick<AiConfigEntry, "exists" | "read_only" | "deleted_restorable" | "remembered_link_target" | "symlink">,
): boolean {
  return !entry.read_only && (entry.symlink?.broken === true || (!entry.exists && (!entry.deleted_restorable || entry.remembered_link_target !== null)));
}

/** 保存後の「いつから効くか」の知らせ（作業中のチャットがあればその数も添える） */
export function effectNoticeText(effect: AiConfigEffect, busyChats: number): string {
  const base = AI_CONFIG_EFFECT_LABELS[effect];
  return busyChats > 0 ? `${base}（いま作業中のチャット ${busyChats} 件は、いまの作業が終わるまで前の設定のままです）` : base;
}

/** 共用バッジの文（「Codex・Gemini も読む」） */
export function sharedWithLabel(sharedWith: readonly ProviderId[]): string | null {
  if (sharedWith.length === 0) return null;
  return `${sharedWith.map((p) => PROVIDER_LABELS[p]).join("・")} も読む`;
}

/** シンボリックリンクの行き先の表示文 */
export function symlinkLabel(link: AiConfigSymlink): string {
  if (link.is_global_all) return "→ すべての AI のファイル";
  return link.broken ? `→ ${link.display_target}（行き先なし）` : `→ ${link.display_target}`;
}

/** 削除時の確認ダイアログの文言（リンク・すべてのプロジェクト・このプロジェクト・参照元 AI の警告） */
export function deleteConfirmCopy(
  entry: Pick<AiConfigEntry, "display_path" | "scope" | "symlink">,
  linkedBy: readonly ProviderId[],
): { title: string; message: string; confirmLabel: string } {
  if (entry.symlink) {
    return {
      title: `リンク「${entry.display_path}」を消しますか？`,
      message: "リンクだけを消します（行き先のファイルの中身は残ります）。戻したくなったら同じ行の「作る」でリンクを作り直せます。",
      confirmLabel: "リンクを消す",
    };
  }
  const linkWarn =
    linkedBy.length > 0
      ? `${linkedBy.map((p) => PROVIDER_LABELS[p]).join("・")} がこのファイルを読んでいます。\n`
      : "";
  if (entry.scope === "user") {
    return {
      title: `「${entry.display_path}」を消しますか？`,
      message: `${linkWarn}ゴミ箱には入れず、AI の設定のタブの中で 30 日まで戻せます。`,
      confirmLabel: "消す",
    };
  }
  return {
    title: `「${entry.display_path}」をゴミ箱に入れますか？`,
    message: `${linkWarn}Kickoff のゴミ箱に入り、3 日は元に戻せます。`,
    confirmLabel: "ゴミ箱に入れる",
  };
}

/** 画面を読むツール（get_user_view）に渡す、表面ごとのいま開いている AI の設定の状態（中身は持たない） */
export interface ActiveAiConfigState {
  path: string | null;
  scope: AiConfigScope | null;
  readCursor: (() => { line: number | null; selection: UserViewSelection | null } | null) | null;
}

const activeBySurface = createCell<Readonly<Record<string, ActiveAiConfigState>>>({});

export function setActiveAiConfigView(surface: string, state: ActiveAiConfigState | null): void {
  const next = { ...activeBySurface.get() };
  if (state) next[surface] = state;
  else delete next[surface];
  activeBySurface.set(next);
}

export function getActiveAiConfigView(surface: string): ActiveAiConfigState | null {
  return activeBySurface.get()[surface] ?? null;
}
