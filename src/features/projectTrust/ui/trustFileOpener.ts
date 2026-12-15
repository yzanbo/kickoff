// プロジェクトの信頼で見つけた設定ファイルを押したときの開き方（上の機能 aiConfig が登録する拡張点）
import { definePoint } from "@/foundation/ui/points";

export interface TrustFileOpenArgs {
  projectId: number;
  worktree: string | null;
  file: string;
  /** 設定のダイアログから開いたとき true（ダイアログを閉じてから開く） */
  fromDialog: boolean;
}

export interface TrustFileOpener {
  open(args: TrustFileOpenArgs): void;
}

/** 信頼の確かめ・設定の「信頼」のファイル名を押したときの登録先（Mac のアプリだけで上の機能が登録する） */
export const trustFileOpener = definePoint<TrustFileOpener>("projectTrust.fileOpener");

/** 登録された開き方があるか */
export const hasTrustFileOpener = (): boolean => trustFileOpener.items().length > 0;

/** 登録された開き方でファイルを開く（登録がなければ何もしない） */
export function openTrustFile(args: TrustFileOpenArgs): void {
  trustFileOpener.items()[0]?.open(args);
}
