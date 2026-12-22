import { useMemo, type ReactNode } from "react";
import { canPopout, openPopout, type PopoutRoute } from "@/foundation/ui/navigation/popout";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { useCloseCheck } from "@/foundation/ui/document/useCloseCheck";
import { useDeclareWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { SideScope } from "@/features/conversation/ui";
import { SideFileView } from "./SideFileView";
import { FileLinksProvider } from "@/features/files/ui/links/FileLinksProvider";
import type { FileRef } from "@/features/files/ui/links/fileRefs";
import { fileLinkPlaceOf } from "@/features/files/ui/links/linkPlace";
import { changesWindowTitle, openFileRef, useFileLinks, type FileLinkSource } from "@/features/files/ui/links/useFileLinks";
import { changesRequest, openToolView, useProjects } from "@/features/projects/ui";

/**
 * 別ウィンドウのファイル（作業場所の変更・中身）の開き方: 変更・中身は設定によらず別ウィンドウで開き、「ツールパネルのファイルで開く」はメインのウィンドウで開く
 * （見ているウィンドウの外のメインのウィンドウを動かさないため。共通のチャットはメインのウィンドウにもないので出さない）
 */
function usePopoutFileLinks(base: FileLinkSource | undefined, place: { chatId: number; projectId: number; worktree?: string; noDock?: number }): FileLinkSource | undefined {
  const { chatId, projectId, worktree, noDock } = place;
  return useMemo(() => (base ? popoutFileLinks(base, { chatId, projectId, worktree, noDock }) : undefined), [base, chatId, projectId, worktree, noDock]);
}

/** 別ウィンドウの中のリンクを別ウィンドウ固定の開き方に直す（共通のチャットから開いた別ウィンドウなら noDock を引き継ぐ） */
export function popoutFileLinks(
  base: FileLinkSource,
  { chatId, projectId, worktree, noDock, canWindow = canPopout() }: { chatId: number; projectId: number; worktree?: string; noDock?: number; canWindow?: boolean },
): FileLinkSource {
  const toolPanelFiles = !noDock && base.openInEditor !== null;
  const place = fileLinkPlaceOf({ setting: "window", toolPanelFiles, canWindow, alwaysWindow: true });
  const at = { projectId, ...(worktree ? { worktree } : {}), ...(!toolPanelFiles ? { noDock: 1 } : {}) };
  const openChangesWindow = (focus?: string) => openPopout({ kind: "changes", chatId, ...at, ...(focus ? { focus } : {}) }, changesWindowTitle(worktree));
  const openFileWindow = (ref: FileRef) => openPopout({ kind: "file", chatId, ...at, ...ref }, ref.path);
  const openWindow = (ref: FileRef) => openFileRef(ref, { projectId, ...(worktree ? { worktree } : {}) }, { file: openFileWindow, changes: openChangesWindow });
  const openInEditor = toolPanelFiles
    ? (ref: FileRef) => openTarget({ kind: "file", projectId, ...ref, ...(worktree ? { worktree } : {}) }, { surface: "page" })
    : null;
  const openChangesInToolPanel = (focus?: string) => openToolView(projectId, "changes", changesRequest(focus, worktree));
  return {
    ...base,
    place,
    openChanges: (focus?: string) => {
      if (place === "window") openChangesWindow(focus);
      else if (place === "toolPanel") openChangesInToolPanel(focus);
    },
    openInEditor,
    openInWindow: canWindow ? openWindow : null,
    open: (ref: FileRef) => {
      if (place === "window") openWindow(ref);
      else if (place === "toolPanel" && openInEditor) openFileRef(ref, { projectId, ...(worktree ? { worktree } : {}) }, { file: openInEditor, changes: openChangesInToolPanel });
    },
  };
}

/** 別ウィンドウの変更・ファイルの枠: ファイルのリンクを別ウィンドウの開き方にし、開いたチャットを「メインのチャット」にする（SideScope） */
export function PopoutFilesFrame({ chatId, projectId, worktree, noDock, children }: { chatId: number; projectId: number; worktree?: string; noDock?: number; children: ReactNode }) {
  const { projectsById } = useProjects();
  const base = useFileLinks({ chatId, projectId, worktree, root: worktree ?? projectsById.get(projectId)?.repo_path }, "");
  const links = usePopoutFileLinks(base, { chatId, projectId, worktree, noDock });
  return (
    <SideScope mainChatId={chatId}>
      <FileLinksProvider source={links}>
        <div className="popout-body">{children}</div>
      </FileLinksProvider>
    </SideScope>
  );
}

/** 別ウィンドウの「ファイル」（ファイルの編集・表示の画面） */
export function FilePopoutPage({ route }: { route: Extract<PopoutRoute, { kind: "file" }> }) {
  // このウィンドウの ⌘K は、このファイルのプロジェクトと作業場所のものを探す
  useDeclareWindowPlace({ projectId: route.projectId, worktree: route.worktree ?? null });
  // 控えに残るものは、次に開いたときに戻るので聞かない（.env など、残らないものだけ）
  useCloseCheck((e) => !e.kept());
  return (
    <PopoutFilesFrame chatId={route.chatId} projectId={route.projectId} worktree={route.worktree} noDock={route.noDock}>
      <SideFileView projectId={route.projectId} worktree={route.worktree} noDock={route.noDock} path={route.path} line={route.line} />
    </PopoutFilesFrame>
  );
}
