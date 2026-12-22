// コードのファイルのウィンドウ間の知らせ（WindowMessageMap に足す。送るのは名前の変更・ゴミ箱をしたウィンドウ、受けるのはそのファイルのタブを持つウィンドウ）

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** ファイル・フォルダの名前を変えた（root = 作業場所の見分け workplaceKey） */
    fileMoved: { root: string; from: string; to: string };
    /** ファイル・フォルダをゴミ箱に入れた */
    fileTrashed: { root: string; path: string };
  }
}

export {};
