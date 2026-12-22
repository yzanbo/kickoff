import { useMemo } from "react";
import type { ProjectFiles } from "@shared/foundation/fileTypes";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { baseName } from "@/foundation/ui/lib/format";
import { open } from "@/foundation/ui/navigation/open";
import { useOpenScope, type OpenScope } from "@/foundation/ui/navigation/openScope";
import { canPopout, openPopout } from "@/foundation/ui/navigation/popout";
import { filesGitImpl } from "@/features/files/ui/filesGit";
import { useWorkplaceFiles } from "@/features/files/ui/filesStore";
import { changesRequest, openToolView, useIsCommonProject } from "@/features/projects/ui";
import { chatSettings, type ChatFileLinks, type ChatFilePlace, type ChatFileSource, type FileOpenPlace } from "@/features/chat/ui";
import { buildFileIndex, type FileIndex, type FileRef } from "./fileRefs";
import { fileLinkPlaceOf, type FileLinkPlace, type FileLinkScope } from "./linkPlace";

/** リンクの元（チャットの拡張点の ChatFileSource の中身）: 作業場所のファイルの一覧（ここにあるものだけをチップにする。root は作業場所のフォルダ）と開き方。右クリックのメニューは FileLinksProvider が足す */
export interface FileLinkSource extends ChatFileSource, Pick<ChatFileLinks, "open" | "openInEditor" | "openChanges" | "place"> {
  index: FileIndex;
  /** 右クリックの「別ウィンドウで開く」（変わったファイルなら変更の別ウィンドウ、なければ中身。別ウィンドウを開けないときは null） */
  openInWindow: ((ref: FileRef) => void) | null;
  /** 開く範囲の中のリンクなら、その範囲（右クリックのメニューの項目を変える） */
  scope?: FileLinkScope;
}

/**
 * 押したファイルの開き方を決める（ツールパネル・別ウィンドウで共通）: 行の番号があれば中身（その行を目立たせる）、作業場所にコミットしていない変更があれば
 * 変更のそのファイルの位置、なければ中身（Git の状態が読めなければ中身）
 */
export function openFileRef(ref: FileRef, place: { projectId: number; worktree?: string }, to: { file: (ref: FileRef) => void; changes: (focus: string) => void }) {
  if (ref.line) return to.file(ref);
  void filesGitImpl()
    .hasChange({ projectId: place.projectId, worktree: place.worktree ?? null }, ref.path)
    .then((changed) => (changed ? to.changes(ref.path) : to.file(ref)));
}

/**
 * チャットの中のファイルを押して開くための情報（FileLinksProvider に渡す）。
 * チャットの作業場所（ワークツリーならそのフォルダ、なければ本体）のファイルの一覧を読み、作業が終わるたびに読み直す（新しく作ったファイルもチップにする）。
 * 設定「ファイルを開く場所」（ツールパネル / 別ウィンドウ）に従い、変わったファイルなら差分・変わっていなければ中身を開く。共通のチャットは設定によらず別ウィンドウ。
 * 一覧が読めない（フォルダが消えたなど）間は undefined（チップにしない）
 */
export function useFileLinks(place: ChatFilePlace, version: unknown): FileLinkSource | undefined {
  const { chatId, projectId, worktree, root } = place;
  const common = useIsCommonProject(projectId);
  const [setting] = useSetting(chatSettings.fileOpenIn);
  const scope = useOpenScope();
  const { data } = useWorkplaceFiles({ projectId, worktree: worktree ?? null }, { version });
  return useMemo(
    () => (data && root ? fileLinksFor({ files: data, root, projectId, worktree, chatId, common, setting, scope }) : undefined),
    [data, root, projectId, worktree, chatId, common, setting, scope],
  );
}

/** 変更の別ウィンドウの見出し */
export const changesWindowTitle = (worktree?: string): string => `変更 — ${worktree ? `ワークツリー ${baseName(worktree)}` : "本体"}`;

/**
 * 作業場所のファイルの一覧から、押して開くための情報を作る（いまの作業場所と、作業場所を移す前の作業場所（pastWorkplace.tsx）で同じ形）。
 * 開くのはその作業場所（worktree。本体なら undefined）のファイル・変更。共通のチャット（common）は共通の画面にファイルのタブがないので、
 * 設定によらず別ウィンドウで開き、「ツールパネルのファイルで開く」は出さない（openInEditor が null）。
 * 開く範囲（scope）がファイルを受けるなら、押し方・設定・変更の有無によらず中身をその範囲で開く（変更は「差分を見る」を押したときだけ、変更の別ウィンドウで）
 */
export function fileLinksFor({
  files,
  root,
  projectId,
  worktree,
  chatId,
  common,
  setting,
  scope = null,
  canWindow = canPopout(),
}: {
  files: ProjectFiles;
  root: string;
  projectId: number;
  worktree: string | undefined;
  chatId: number;
  common: boolean;
  setting: FileOpenPlace;
  scope?: OpenScope | null;
  canWindow?: boolean;
}): FileLinkSource {
  const place = { projectId, ...(worktree ? { worktree } : {}) };
  const at: FileLinkPlace | null = fileLinkPlaceOf({ setting, toolPanelFiles: !common, canWindow });
  const openInToolPanel = (ref: FileRef) => open({ kind: "file", projectId, ...ref, worktree });
  const openChangesInToolPanel = (focus?: string) => openToolView(projectId, "changes", changesRequest(focus, worktree));
  const noDock = common ? { noDock: 1 } : {};
  const openFileWindow = (ref: FileRef) => openPopout({ kind: "file", chatId, ...place, ...ref, ...noDock }, ref.path);
  const openChangesWindow = (focus?: string) => openPopout({ kind: "changes", chatId, ...place, ...noDock, ...(focus ? { focus } : {}) }, changesWindowTitle(worktree));
  const targetOf = (ref: FileRef) => ({ kind: "file", projectId, ...ref, worktree }) as const;
  if (scope?.accepts(targetOf({ path: "" }))) {
    return {
      index: buildFileIndex(files.files, root, files.truncated),
      place: "scope",
      open: (ref) => scope.open(targetOf(ref)),
      // ⌘ を押しながらでも範囲で開く（null なら open と同じ）
      openInEditor: null,
      openInWindow: null,
      openChanges: openChangesWindow,
      // 名指しなので、別ウィンドウの中からでも本体のツールパネルに開く
      scope: { label: scope.label, openInToolPanel: common ? null : (ref) => open(targetOf(ref), { surface: "page" }) },
    };
  }
  const openInWindow = canWindow ? (ref: FileRef) => openFileRef(ref, place, { file: openFileWindow, changes: openChangesWindow }) : null;
  const openChanges = (focus?: string) => {
    if (at === "window") openChangesWindow(focus);
    else if (at === "toolPanel") openChangesInToolPanel(focus);
  };
  const openDefault = (ref: FileRef) => {
    if (at === "window") openFileRef(ref, place, { file: openFileWindow, changes: openChangesWindow });
    else if (at === "toolPanel") openFileRef(ref, place, { file: openInToolPanel, changes: openChangesInToolPanel });
  };
  return {
    index: buildFileIndex(files.files, root, files.truncated),
    place: at,
    // ファイルのタブがない（共通）印も兼ねる（開き方の項目・説明は FileLinksProvider がこれで決める。別ウィンドウ・開けないリンクに直しても null のまま）
    openInEditor: common ? null : openInToolPanel,
    openInWindow,
    openChanges,
    open: openDefault,
  };
}
