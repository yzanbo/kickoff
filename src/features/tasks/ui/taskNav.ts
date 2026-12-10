// 一覧と 1 件の画面が受け取る、置き場所と切り替え（ツールパネル・チャットの右の欄で同じ部品を使う）
import { open } from "@/foundation/ui/navigation/open";

export interface TaskNav {
  projectId: number;
  /** チャットの右の欄ならそのチャット（ノートをその右の欄に開く。ツールパネルなら null = ツールパネルのノートに開く） */
  fromChatId: number | null;
  /** 同じ欄で 1 件の画面にする */
  openTask(number: number): void;
  /** 一覧へ戻る */
  back(): void;
}

/** ノート（ノートのフォルダからの相対パス）を、いまの置き場所から開く */
export const openNoteFrom = (nav: TaskNav, path: string): void => void open({ kind: "note", projectId: nav.projectId, path }, { fromChatId: nav.fromChatId });
