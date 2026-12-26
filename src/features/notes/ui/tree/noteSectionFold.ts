// 欄の開閉の覚え方（hooks/useFold の場所とキー。defaultOpen: 覚えていないときに開いているか）
export interface NoteSectionFold {
  place: string;
  key: string;
  defaultOpen?: boolean;
}

// 1 つのプロジェクトのノートの画面で、持ち主の見出し（ふつうのノートの欄。中に AI に見せないノートの行も入る）の開閉。共通のノートは、どのプロジェクトのツールパネルでも同じ
export const noteOwnerFold = (projectId: number, common: boolean): NoteSectionFold => ({ place: "notes", key: common ? "common" : `p${projectId}` });
