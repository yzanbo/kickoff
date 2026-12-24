// プロジェクトの「ファイル」「検索」「変更」の画面の右（パネルの files。開いたファイル・差分をタブで並べ、ドラッグで上下・左右に分けられる）の操作
import { openInFocusedPane, panelStateOf, type PanelTab, beginExternalTabDrag, endExternalTabDrag, EXTERNAL_TAB_MIME } from "@/features/panel/ui";
import { confirmLeave as confirmUnsavedLeave } from "@/foundation/ui/document/leaveLocal";
import { useHasUnsaved, useUnsaved, type UnsavedEntry } from "@/foundation/ui/document/unsaved";
import { startDragGhost } from "@/foundation/ui/kit/dragGhost";
import { dragKind, jsonCodec, projectPathsOf, type ProjectPaths } from "@/foundation/ui/kit/drag/dragKind";
import { useOptionalSetting } from "@/foundation/ui/hooks/useSetting";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { workplaceKey, type WorkplaceRef } from "@/foundation/ui/workplace/workplace";
import type { DragEvent } from "react";
import { registerStoredDraft, storedDraftOf } from "./storedFileDraft";
import type { Selection } from "./tabSelection";

export type FileTab = Extract<PanelTab, { kind: "projectFile" }>;

const isFileTab = (t: PanelTab): t is FileTab => t.kind === "projectFile";
const fileTabsOf = (panelKey: string) => panelStateOf(panelKey).tabs.filter(isFileTab);

/**
 * タブのキー: 中身（エクスプローラー・検索の行から）はファイルごとに 1 つ（検索の別の行から開いても同じタブで、その行へ移る）。
 * 差分（変更の一覧から）はステージ済み・未ステージごとに 1 つ（VS Code と同じく、同じファイルの中身のタブとは別）
 */
export const fileTabKeyOf = (projectId: number, sel: Selection) =>
  sel.staged === undefined || sel.line !== undefined ? `pfile:${projectId}:${sel.path}` : `pdiff:${projectId}:${sel.staged ? "staged" : "unstaged"}:${sel.path}`;

/** 選択からタブを作る */
export const fileTabOf = (projectId: number, sel: Selection): FileTab => ({
  key: fileTabKeyOf(projectId, sel),
  kind: "projectFile",
  projectId,
  path: sel.path,
  ...(sel.staged !== undefined ? { staged: sel.staged } : {}),
  ...(sel.line !== undefined ? { line: sel.line } : {}),
  ...(sel.edit ? { edit: true } : {}),
  ...(sel.focus ? { focus: true } : {}),
});

/**
 * 自分の作業場所を持つ、中身のタブ（作業場所の違うファイルを並べる欄。タスク関連ウィンドウ）。キーにも作業場所を入れ、同じ名前の別のワークツリーのファイルと
 * 取り違えない（取り違えると、本体のファイルに保存してしまう）
 */
export const placedFileTabOf = (place: WorkplaceRef, file: { path: string; line?: number }): FileTab => ({
  ...fileTabOf(place.projectId, { path: file.path, ...(file.line !== undefined ? { line: file.line } : {}) }),
  key: `wfile:${workplaceKey(place)}:${file.path}`,
  worktree: place.worktree,
});

/** タブの選択（中身の出し方） */
export const selectionOf = (t: FileTab): Selection => ({
  path: t.path,
  ...(t.staged !== undefined ? { staged: t.staged } : {}),
  ...(t.line !== undefined ? { line: t.line } : {}),
  ...(t.edit ? { edit: true } : {}),
  ...(t.focus ? { focus: true } : {}),
});

/** 未保存の登録簿の、タブの置き場所（欄の覚える名前とタブのキー。FileView が tab に入れる） */
export const fileTabPlace = (panelKey: string, tabKey: string) => `${panelKey}\n${tabKey}`;

export const inTab = (panelKey: string, tabKey: string) => {
  const place = fileTabPlace(panelKey, tabKey);
  return (e: UnsavedEntry) => e.tab === place;
};

/** そのタブに保存していない変更があるか（タブの × の代わりに「●」を出す。VS Code と同じ）。まだ表示していないタブは、残っている控えで見る */
export function useFileTabDirty(panelKey: string, tab: FileTab): boolean {
  const mine = inTab(panelKey, tab.key);
  const opened = useUnsaved(mine).length > 0;
  const dirty = useHasUnsaved(mine);
  const [stored] = useOptionalSetting(storedDraftOf(workplaceKey(useWorkplace(tab.projectId, tab.worktree)), tab), null);
  return opened ? dirty : stored !== null;
}

/** 欄ごとの、見ている作業場所（作業場所を持たないタブが、どこのファイルか。欄を描いている間だけ） */
const panelPlaces = new Map<string, WorkplaceRef>();

/** 欄の作業場所を届ける（やめるときは返り値を呼ぶ） */
export function rememberPanelPlace(panelKey: string, place: WorkplaceRef): () => void {
  panelPlaces.set(panelKey, place);
  return () => {
    if (panelPlaces.get(panelKey) === place) panelPlaces.delete(panelKey);
  };
}

/**
 * 保存していない変更があれば、VS Code と同じく 保存 / 保存しない / キャンセル を選んでもらう（ないならそのまま true。未保存の登録簿の confirmLeave）。
 * 保存なら保存できたときだけ、保存しないなら書きかけを捨てて true。キャンセル・保存できなかった（ほかで変わっていたなど）なら false
 */
const confirmLeave = (panelKey: string, tab: FileTab, action: "開く" | "閉じる"): Promise<boolean> => {
  const place = tab.worktree !== undefined ? { projectId: tab.projectId, worktree: tab.worktree } : panelPlaces.get(panelKey);
  // まだ表示していないタブの書きかけも聞く
  const forget = place && registerStoredDraft(place, tab, fileTabPlace(panelKey, tab.key));
  return confirmUnsavedLeave(inTab(panelKey, tab.key), action === "開く" ? { action: "このタブで別のファイルを開きます。" } : {}).finally(() => forget?.());
};

/** タブを閉じてよいか（×。保存していない変更があれば、保存するかを聞く） */
export async function confirmCloseFileTab(panelKey: string, tabKey: string): Promise<boolean> {
  const tab = fileTabsOf(panelKey).find((t) => t.key === tabKey);
  return !tab || confirmLeave(panelKey, tab, "閉じる");
}

/**
 * ファイルを開く（ノートのタブと同じ開き方。パネルの openInFocusedPane）。開いていればそのタブを表示する（検索の別の行・差分の「編集」なら、そのタブの中身を替える）。
 * newTab（右クリックの「新しいタブで開く」・検索の結果の ⌘クリック・新しく作ったとき・チャットから来たとき）なら新しいタブ、ふだんはピントのあるペインで表示中のファイルを入れ替える
 * （保存していない変更があれば保存するかを聞く。表示中がファイルでなければ新しいタブ）
 */
export function openFileTab(panelKey: string, projectId: number, sel: Selection, newTab: boolean): Promise<void> {
  const tab = fileTabOf(projectId, sel);
  return openInFocusedPane(panelKey, tab, {
    newTab,
    changed: (existing) => existing.line !== tab.line || Boolean(existing.edit) !== Boolean(tab.edit),
    confirmReplace: (current) => confirmLeave(panelKey, current, "開く"),
  });
}

/**
 * 自分の作業場所を持つタブでファイルを開く（placedFileTabOf。いつも新しいタブで、開いていればそのタブを表示する）。別の行を指したときだけ、そのタブの中身を開き直す
 * （書きかけがあれば保存するかを聞く。行を指さなければ、見ている所を動かさない）
 */
export const openPlacedFile = (panelKey: string, place: WorkplaceRef, file: { path: string; line?: number }): Promise<void> =>
  openInFocusedPane(panelKey, placedFileTabOf(place, file), {
    newTab: true,
    changed: (existing) => file.line !== undefined && existing.line !== file.line,
    confirmReplace: (current) => confirmLeave(panelKey, current, "開く"),
  });

/** ファイルの画面の木の行を運ぶドラッグ（中身は作業場所からの相対パス。tasks の参考資料の欄が受ける） */
export const FILE_DRAG = dragKind<ProjectPaths>("application/x-kickoff-file", jsonCodec(projectPathsOf));

/**
 * ファイルの画面の木の行のドラッグ（paths は運ぶもの。選んだ行をつかめば選んだものすべて）。ファイルは VS Code と同じく、右のファイルのタブの欄へ落として開く
 * （タブの列ならその位置、中身の端ならその側に分けて開く。落とす側はパネルのタブのドラッグと同じ useTabDrag。開くのはつかんだ 1 つ）。フォルダは開かず運ぶだけ
 */
export const fileDragProps = (panelKey: string, projectId: number) => (node: { path: string; dir: boolean }, paths: () => readonly string[]) => ({
  draggable: true as const,
  onDragStart: (e: DragEvent<HTMLElement>) => {
    const picked = paths();
    FILE_DRAG.start(e, { projectId, paths: picked });
    if (node.dir) return startDragGhost(e, { count: picked.length });
    e.dataTransfer.setData(EXTERNAL_TAB_MIME, node.path);
    startDragGhost(e, { count: picked.length, after: () => beginExternalTabDrag(panelKey, fileTabOf(projectId, { path: node.path })) });
  },
  onDragEnd: () => setTimeout(endExternalTabDrag, 0),
});
