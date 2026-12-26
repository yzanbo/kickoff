import "./EditorTab.css";
import { useEffect, useEffectEvent, useState } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { baseName } from "@/foundation/ui/lib/format";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { open } from "@/foundation/ui/navigation/open";
import type { FileTarget } from "@/foundation/ui/navigation/router";
import { storage } from "./storage";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { ListRail } from "@/foundation/ui/kit/ListRail";
import { codeSearchFocus, folderSearch } from "./codeSearchFocus";
import { WorktreePicker } from "@/foundation/ui/workplace/WorktreePicker";
import { WorkplaceBars } from "@/foundation/ui/workplace/workplaceDecor";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { FilesPane } from "./FilesPane";
import { SearchView } from "./SearchView";
import { openableFolders, parentFolders } from "@/foundation/ui/kit/list/treeModel";
import type { ChangesView } from "./tabSelection";
import { filesGitImpl, useFilesGitStatus } from "./filesGit";
import { FileTabsContext, type FileTabsEnv } from "./ProjectFileTab";
import { useFileTabs } from "./useFileTabs";
import { fileDragProps } from "./fileTabs";
import { type PanelScope, Panel, type PanelFrame } from "@/features/panel/ui";
import { useFileOps } from "./useFileOps";
import { FileTreeMenu } from "./FileTreeMenu";
import { useProjectFiles } from "./useProjectFiles";
import { useProjectSearch } from "./useProjectSearch";
import { useSearchReplace } from "./useSearchReplace";
import { GitInitNotice } from "@/features/projects/ui";
import { useShownHere } from "@/features/palette/ui";
import { diffRecentRef, fileRecentRef } from "./filePaletteModel";
import { useOpenChangeRequest } from "./useOpenChangeRequest";

/** 右のファイルのタブの欄は画面そのものなので、閉じる・幅を変えるなどの道具を出さない */
const FIXED_FRAME: PanelFrame = { fixed: true };

/**
 * プロジェクトの「ファイル」「検索」「変更」の画面（VS Code のアクティビティバーと同じく、ツールバーで切り替える。view がいまの画面）。
 * - ファイル（エクスプローラー）: フォルダの木。変更のあるファイルとフォルダだけ色を変える（FilesPane）
 * - 検索: ファイルの中を探す（SearchView）
 * - 変更（ソース管理）: ステージされている変更・変更（未追跡・競合を含む）（ChangesPane）
 * 選んだファイルは右にタブで並べる（useFileTabs。ノートのタブと同じく、ふつうに押すと表示中のタブの中身を入れ替え、右クリックの「新しいタブで開く」で新しいタブ。タブのドラッグで上下・左右に分けられる。
 * 中身は ProjectFileTab）。3 つのタブを行き来しても同じ部品のままなので、開いたファイル・編集中の状態・開いたフォルダ・検索・Git の操作の様子は共有する。履歴は「履歴」の画面（HistoryTab）
 */
export function EditorTab({
  view,
  projectId,
  repoPath,
  worktree,
  onWorktreeChange,
  openFile,
  openChange,
  panelScope,
  visible = true,
}: {
  /** 左の一覧の表示（いまのタブ） */
  view: ChangesView;
  projectId: number;
  repoPath: string;
  /** 見ている作業場所（ワークツリーのフォルダ。undefined なら本体） */
  worktree?: string;
  onWorktreeChange: (worktree: string | undefined) => void;
  /** 開くファイル（チャットの返答のファイルのチップから。この作業場所のもの） */
  openFile?: FileTarget;
  /** 変更を選ぶファイル（⌘K の最近開いたものから。変更の画面のときだけ渡す。頼みごとに別の値） */
  openChange?: { path: string };
  /** 右のファイルのタブを覚える範囲（ツールパネルは作業場所ごと） */
  panelScope: PanelScope;
  /** 利用者に見せているか（閉じたツールパネル・裏の画面は false。⌘K の「いま見ているもの」に使う） */
  visible?: boolean;
}) {
  const rootName = baseName(worktree ?? repoPath);
  // Git の変更（一覧と差分。開いている間は一定の間隔でも取り直す。同じ作業場所のタブのバッジとは同じ購読）
  const git = useFilesGitStatus({ projectId, worktree: worktree ?? null }, true);
  const { ChangesPane, changeSelection } = filesGitImpl();
  const selection = useFileTabs(projectId, panelScope);
  const { selected, setSelected } = selection;
  // 見せているファイル（変更の画面では、そのファイルの変更）は ⌘K の「いま見ているもの」にする（最近開いたものから除く。覚えるのは ⌘K・AI のツールから開いたときだけ）
  useShownHere(visible && selected ? (view === "changes" ? diffRecentRef : fileRecentRef)(projectId, selected.path, worktree ?? null) : null);
  // ⌘K の最近開いたものから頼まれたファイルの変更を、Git の状態を読み終えてから選ぶ
  useOpenChangeRequest(openChange, git, (change) => void setSelected(changeSelection(git, { path: change.path, staged: change.staged }), true));
  // エクスプローラーで開いているフォルダ（表示を切り替えても残す）
  const [openFolders, setOpenFolders] = useState<Set<string>>(() => new Set());
  // Git で管理していないフォルダでも、ファイルの一覧と検索は出す（変更だけ Git の案内にする）
  const files = useProjectFiles(projectId, view === "files" && git.repo !== null, git.version);
  const search = useProjectSearch(projectId);
  // 変更の一覧の操作（ステージ・コミット・プッシュなど）の実行中と失敗（表示を切り替えても残す）
  const gitAction = useAction();
  // ファイル・フォルダの操作（ファイルの画面・変更の画面の Enter・右クリック。新しいファイル・ゴミ箱はファイルの画面だけ）。フォルダの名前を変えたら、開いていたフォルダも付け替える
  const fileOps = useFileOps(projectId, {
    selection,
    git,
    onMoved: (from, to) =>
      setOpenFolders((prev) => new Set([...prev].map((p) => (p === from || p.startsWith(`${from}/`) ? to + p.slice(from.length) : p)))),
    // 名前の欄・作ったものを見せるため、そのフォルダーとその上を開く
    onReveal: (folder) => setOpenFolders((prev) => new Set([...prev, folder, ...parentFolders(folder)])),
    gitRun: (action, paths) => void gitAction.guard(() => git.act(action, paths)),
  });
  const { rename, create } = fileOps;
  // 検索の結果の置換（すべて・ファイルごと・行ごと。元に戻す）
  const replacer = useSearchReplace(projectId, { search, selection, git });
  // 左の一覧の幅（右端のつまみをドラッグで変える。ダブルクリックで元に戻す。覚えておく）
  const { paneRef: listPaneRef, ...list } = useDragSize({ setting: storage.settings.listWidth, min: 200, keep: 320 });
  // 左の一覧を隠しているか（3 つのタブで共通。隠している間は一覧を戻す列 ListRail に戻すボタン）
  const [listHidden, setListHidden] = useSetting(storage.settings.changesListHidden);
  const hideList = () => setListHidden(true);
  // ⌘⇧F（検索の欄にピントを置く頼み）が来たら、隠していた一覧を出す（検索の欄は一覧の中にあるため。頼みは出した SearchView が受け取る）
  const showListForSearch = useEffectEvent(() => {
    if (listHidden) setListHidden(false);
  });
  useEffect(() => {
    if (codeSearchFocus.peek()) showListForSearch();
    return codeSearchFocus.subscribe(showListForSearch);
  }, []);
  // フォルダー内を検索する頼み（このプロジェクトの検索の画面が受け取る。頼んでから検索の画面に変わったときも）
  const takeFolderSearch = useEffectEvent(() => {
    const asked = folderSearch.peek();
    if (view !== "search" || asked?.projectId !== projectId) return;
    folderSearch.take();
    search.findInFolder(asked.folder);
    showListForSearch();
  });
  useEffect(() => {
    takeFolderSearch();
    return folderSearch.subscribe(takeFolderSearch);
  }, [view]);
  // ほかから開くよう頼まれたファイル（ツールパネルへの頼み。チャットの返答のファイルのチップなど）: エクスプローラーでそのファイルを選び（行があればその行へ）、
  // 上のフォルダを開く（頼みはツールパネルが片付けるので、同じファイルをもう一度押しても開ける）
  const revealOpenFile = useEffectEvent((path: string, line: number | undefined) => {
    setOpenFolders((prev) => new Set([...prev, ...parentFolders(path)]));
    void setSelected(line ? { path, line } : { path }, true);
  });
  // 残す: ほかの画面からの頼みを受け、選んだファイルを保存する
  useEffect(() => {
    if (openFile) revealOpenFile(openFile.path, openFile.line);
  }, [openFile]);

  // 作業場所（本体・ワークツリー）の切り替え。ワークツリーが本体だけなら空（CSS で隠す）。
  // 読み込みに失敗しても先に描く（作業場所がコアに断られたときに、選び直して抜け出せるように）
  const workplaceBar = (
    <div className="changes-bar">
      <WorktreePicker projectId={projectId} value={worktree} onChange={onWorktreeChange} version={git.version} />
      {/* ワークツリーの作業の流れ（PR を作る・PR の状態・マージされたら片付ける。worktrees が作業場所の飾りに登録する） */}
      {worktree && <WorkplaceBars projectId={projectId} path={worktree} onFinished={() => onWorktreeChange(undefined)} />}
    </div>
  );
  if (git.repo === null) {
    if (!git.error) return <p className="muted small">読み込み中…</p>;
    return (
      <>
        {workplaceBar}
        <ErrorText message={git.error} onRetry={() => void git.refresh()} />
      </>
    );
  }
  if (!git.repo && view === "changes") return <GitInitNotice projectId={projectId} onStarted={git.refresh} />;

  const env: FileTabsEnv = { projectId, repoPath, git, open: (next) => void setSelected(next) };
  const folders = {
    open: openFolders,
    toggle: (path: string) =>
      setOpenFolders((prev) => {
        const next = new Set(prev);
        if (!next.delete(path)) next.add(path);
        return next;
      }),
    // すべて開く（無視しているフォルダは開かない）
    openAll: () => setOpenFolders(new Set(openableFolders(files.tree ?? []))),
    closeAll: () => setOpenFolders(new Set()),
  };

  return (
    <>
    {workplaceBar}
    <div className={cx("changes", list.resizing && "resizing")}>
      {listHidden ? (
        <ListRail label={view === "files" ? "ファイルの一覧を表示" : view === "search" ? "検索を表示" : "変更の一覧を表示"} onShow={() => setListHidden(false)} />
      ) : (
      <>
      <aside
        ref={listPaneRef}
        className="changes-list"
        style={{ width: list.size }}
        aria-label={view === "files" ? "すべてのファイル" : view === "search" ? "検索" : "変更のあるファイル"}
      >
        {view === "search" ? (
          <SearchView search={search} root={worktree ?? repoPath} replacer={replacer} selected={selected} onSelect={(path, line, newTab) => void setSelected({ path, line }, newTab)} onHideList={hideList} />
        ) : view === "files" ? (
          <FilesPane
            rootName={rootName}
            git={git}
            files={files}
            marks={git.marks}
            folders={folders}
            selected={selected?.path}
            onSelect={(path, newTab) => void setSelected({ path }, newTab)}
            rename={rename}
            create={create}
            fileDrag={fileDragProps(selection.panel.key, projectId)}
            onHideList={hideList}
          />
        ) : (
          <ChangesPane status={git} action={gitAction} selected={selected} onSelect={(next, newTab) => void setSelected(next, newTab)} rename={rename} onHideList={hideList} />
        )}
      </aside>
      <div className="pane-resizer" aria-label="一覧の幅を変える" {...list.handle} />
      </>
      )}
      {/* 開いたファイルのタブ（中身が使う Git の状態などは FileTabsContext で渡す） */}
      <FileTabsContext.Provider value={env}>
        <Panel panel={selection.panel} frame={FIXED_FRAME} />
      </FileTabsContext.Provider>
    </div>
    <FileTreeMenu
      ops={fileOps}
      root={worktree ?? repoPath}
      explorer={view === "files"}
      // フォルダーの右クリックの「フォルダー内を検索」: 含めるファイルをそのフォルダーにして、ツールパネルの検索へ
      onFindInFolder={(folder) => {
        folderSearch.ask({ projectId, folder });
        open({ kind: "projectView", projectId, view: "search" });
      }}
      // 右クリックの「新しいタブで開く」（変更の一覧からなら、そのまとまりの差分）
      openTab={(path, staged) => void setSelected(staged === undefined ? { path } : changeSelection(git, { path, staged }), true)}
      openInToolPanelFiles={(path) => open({ kind: "file", projectId, path, worktree })}
    />
    </>
  );
}
