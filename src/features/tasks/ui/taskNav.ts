// 一覧と 1 件の画面が受け取る、置き場所と切り替え（ツールパネル・チャットの右の欄で同じ部品を使う）
import { openInDocsWindow } from "@/features/notes/ui";

export interface TaskNav {
  projectId: number;
  /** 同じ欄で 1 件の画面にする */
  openTask(number: number): void;
  /** 一覧へ戻る */
  back(): void;
}

/** ノート（ノートのフォルダからの相対パス）を、タスクの画面を残したまま資料のウィンドウに開く（プロジェクトごとに 1 つ・タブで並べる） */
export const openNoteFrom = (nav: TaskNav, path: string): void => openInDocsWindow(nav.projectId, path);
