import { useMemo } from "react";
import { mapTabs, usePanel, type PanelScope, focusedTabOf } from "@/features/panel/ui";
import type { Selection } from "./tabSelection";
import { isUnder, remapPrefix } from "@shared/foundation/path";
import { dirtyUnder } from "@/foundation/ui/document/unsaved";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { forgetFileDrafts, moveFileDrafts } from "./fileDrafts";
import { fileTabOf, openFileTab, selectionOf } from "./fileTabs";

/**
 * ファイル・検索・変更のタブの右の、開いたファイルをタブで並べるパネル（files。ノートのタブの右と同じく、タブのドラッグ・右クリック・⌘\ で上下・左右に分けられる）と、
 * 左の一覧から開く操作。選んでいるファイル（selected）は、ピントのあるペインで表示中のタブ。scope はプロジェクト（または作業場所ごと）
 */
export function useFileTabs(projectId: number, scope: PanelScope) {
  // ファイルの一覧の右のタブの欄はいつも開いておく（タブがなければ案内。欄の決まりの alwaysOpen）
  const panel = usePanel("files", scope);
  const { key } = panel;
  const root = workplaceKey(useWorkplace(projectId));
  const focused = focusedTabOf(panel);
  const selected = useMemo(() => (focused?.kind === "projectFile" ? selectionOf(focused) : undefined), [focused]);
  return {
    panel,
    /** 選んでいるファイル（ピントのあるペインで表示中のタブ。左の一覧の選んでいる行） */
    selected,
    /** ファイルを開く（newTab = ⌘クリック・新しく作ったとき・チャットから来たとき。確かめてやめることがあるので async。画面からは void で呼ぶ） */
    setSelected: (next: Selection, newTab = false) => openFileTab(key, projectId, next, newTab),
    /** そのファイル・フォルダの中の、保存していない変更のあるファイル（別ウィンドウに開いたものも。名前を変える・ゴミ箱に入れる・置換の前に確かめる。なければ null） */
    dirtyUnder: (path: string) => dirtyUnder(root, path),
    /** 名前を変えたファイル・フォルダ（from）のタブと書きかけの控えを、新しいパス（to）に付け替える（確かめない。先に保存してもらっている） */
    relocate: (from: string, to: string) => {
      mapTabs(
        "projectFile",
        (t) => (isUnder(t.path, from) ? fileTabOf(projectId, { ...selectionOf(t), path: remapPrefix(t.path, from, to) }) : t),
        [key],
      );
      moveFileDrafts(root, from, to);
    },
    /** ゴミ箱に入れたファイル・フォルダ（path）のタブを閉じ、書きかけの控えを消す（確かめない。保存していない変更も捨てる） */
    forget: (path: string) => {
      mapTabs("projectFile", (t) => (isUnder(t.path, path) ? null : t), [key]);
      forgetFileDrafts(root, path);
    },
  };
}

export type ChangesSelection = ReturnType<typeof useFileTabs>;
