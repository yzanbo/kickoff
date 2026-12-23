// projects ⇄ chat・groups の拡張点: プロジェクトの並び（最近動いた順）・プロジェクトの画面・ツールパネル・フォルダの変更が読むチャットと、
// プロジェクトの画面が届くのを待つグループ（チャットは chat、グループは groups が contributes.ts で 1 つずつ登録する。登録がなければチャットなし・読み込み済み）
import { definePoint } from "@/foundation/ui/points";

/** projects が見るチャットの項目（chat の Chat の一部） */
export interface ProjectChat {
  id: number;
  project_id: number;
  worktree_path: string | null;
  active_at: string;
  archived_at: string | null;
}

/** 一覧を読み終えたか */
export interface ProjectLoad {
  loaded: boolean;
  error: string | undefined;
}

export interface ProjectChats {
  /** ID の知っているチャット（部品から。変わったときだけ描き直す） */
  useKnownChat(id: number): ProjectChat | undefined;
  /** そのプロジェクトのいまのチャット（部品の外・操作の途中で読むとき） */
  currentChats(projectId: number): readonly ProjectChat[];
  /** プロジェクトの削除の確かめに添える文（固定したチャットの件数。なければ空） */
  deleteNote(projectId: number): string;
  /** アーカイブしていないチャットの一覧から選んだ値（結果が変わったときだけ描き直す。enabled でなければ読まず undefined） */
  useChatsValue<T extends string | number>(select: (chats: readonly ProjectChat[]) => T, enabled: boolean): T | undefined;
  /** アーカイブしていないチャットの一覧が届いたか（enabled でなければ読まず true。読み込みに失敗している間は false） */
  useChatsLoaded(enabled: boolean): boolean;
  /** そのプロジェクトのチャットの一覧を読み終えたか（プロジェクトの画面は届くまで前のプロジェクトを出す） */
  useLoad(projectId: number): ProjectLoad;
}

/** プロジェクトのグループの一覧を読み終えたか（groups が登録する） */
export interface ProjectChatGroups {
  useLoad(projectId: number): ProjectLoad;
}

export const projectChats = definePoint<ProjectChats>("projectChats", { key: () => "chat" });
export const projectChatGroups = definePoint<ProjectChatGroups>("projectChatGroups", { key: () => "groups" });

const LOADED: ProjectLoad = { loaded: true, error: undefined };
const NO_CHATS: ProjectChats = { useKnownChat: () => undefined, currentChats: () => [], deleteNote: () => "", useChatsValue: () => undefined, useChatsLoaded: () => true, useLoad: () => LOADED };
const NO_GROUPS: ProjectChatGroups = { useLoad: () => LOADED };

/** 登録された実装（hook の名前にしない。理由は files の filesGit.ts の filesGitImpl） */
const chatsImpl = (): ProjectChats => projectChats.items()[0] ?? NO_CHATS;
const groupsImpl = (): ProjectChatGroups => projectChatGroups.items()[0] ?? NO_GROUPS;

export const currentProjectChats = (projectId: number) => chatsImpl().currentChats(projectId);
export const projectChatsDeleteNote = (projectId: number) => chatsImpl().deleteNote(projectId);
export function useKnownProjectChat(id: number): ProjectChat | undefined {
  return chatsImpl().useKnownChat(id);
}

export function useProjectChatsValue<T extends string | number>(select: (chats: readonly ProjectChat[]) => T, enabled: boolean): T | undefined {
  return chatsImpl().useChatsValue(select, enabled);
}

export function useProjectChatsLoaded(enabled: boolean): boolean {
  return chatsImpl().useChatsLoaded(enabled);
}

export function useProjectChatsLoad(projectId: number): ProjectLoad {
  return chatsImpl().useLoad(projectId);
}

export function useProjectGroupsLoad(projectId: number): ProjectLoad {
  return groupsImpl().useLoad(projectId);
}
