// files の画面の API（ほかの機能から読むもの）
import { storage } from "./storage";

export { EditorViewPage } from "./projectViewPages";
export { EditorTab } from "./EditorTab";
export { PopoutFilesFrame } from "./PopoutFiles";
export { resolveSideEditorOpener } from "./links/linkPlace";

/** ほかの機能も読む保存の設定（宣言は ./storage.ts） */
export const filesSettings = { listWidth: storage.settings.listWidth } as const;

/** Git の拡張点（git が登録する。形は ./filesGit.ts） */
export { filesGit } from "./filesGit";
export type { BlameLines, ChangeMark, ChangeMarks, FileChange, FilesChangesPaneProps, FilesDiffTabProps, FilesGit, FilesGitStatus } from "./filesGit";
export type { Selection } from "./tabSelection";
export { FileTree, siblingNameError, type TreeMulti } from "./FileTree";
export { FILE_DRAG, openPlacedFile, placedFileTabOf } from "./fileTabs";
export { followPlacedFiles } from "./placedFiles";
export type { FileRename } from "./useFileOps";
export { useCodeMenu } from "./useCodeMenu";
/** パスの右クリックの項目（外のアプリ・パスのコピー。git の履歴のコミットのファイルも使う） */
export { PathMenuItems } from "./PathMenuItems";
/** 読むだけのファイルの中身の表（git の履歴の「ファイル全体」も使う） */
export { ReadOnlyCode } from "./ReadOnlyCode";
/** 編集の部品（Monaco の遅延読み込み。上の機能が読むだけ・秘密の伏せ字などを載せて使う） */
export { CodeEditor, type CodeEditorProps, type MonacoEditorInstance, type MonacoTextModel } from "./LazyCodeEditor";
