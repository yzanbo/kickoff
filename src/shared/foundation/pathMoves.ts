// フォルダの引っ越し（features/folderMove）が、機能ごとの「自分の表のパスを直す関数」に渡すもの。下の機能も受け取るので、取り決めは土台に置く

/** ノートの置き場（ふつうのノート / AI に見せないノート） */
export type MovedArea = "notes" | "ai_hidden";

/** 1 つのノートのフォルダ（と、そこを使うプロジェクトの AI に見せないノートのフォルダ）の、前の場所 → いまの場所 */
export interface PathMoves {
  /** このノートのフォルダを使っているプロジェクト（ゴミ箱のものも） */
  projectIds: readonly number[];
  /** 共通のノートのフォルダか */
  common: boolean;
  /** 置き場のフォルダからの相対パスの、いまの場所（動いていなければ同じパス） */
  rel(area: MovedArea, projectId: number | null, path: string): string;
  /** 絶対パスの、いまの場所（置き場の中でなければ同じパス） */
  abs(path: string): string;
  /** 動かしたあとの相対パスに、ファイルがあるか（置き場にもう録音のフォルダがなければ null = 分からない） */
  hasRecording(area: MovedArea, projectId: number | null, path: string): boolean | null;
}
