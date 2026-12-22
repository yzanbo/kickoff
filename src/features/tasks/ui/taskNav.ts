// 一覧と 1 件の画面が受け取る、置き場所と切り替え（ツールパネル・別ウィンドウで同じ部品を使う）
export interface TaskNav {
  projectId: number;
  /** 同じ欄で 1 件の画面にする */
  openTask(number: number): void;
  /** 一覧へ戻る */
  back(): void;
}
