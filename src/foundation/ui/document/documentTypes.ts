// 開いて保存する文書（useDocument）の、渡すものと返すものの形
import type { QueryOptions } from "@/foundation/ui/query/useQuery";
import type { DocumentDraft, SettingFamily } from "@/foundation/ui/storage";
import type { DocumentFile, DocumentStatus } from "./documentState";
import type { UnsavedEntry } from "./unsaved";

/** 文書の読み書きの API（ファイル・ノートが渡す。F は読んだ中身の形で、中身と指紋のほかを持ってよい） */
export interface DocumentSource<F extends DocumentFile = DocumentFile> {
  /** いまの中身（SSE・ウィンドウに戻ったとき・deps が変わったときに取り直す） */
  read(signal: AbortSignal): Promise<F>;
  /** 保存。expectedHash が null なら指紋なしで上書き。ほかで変わっていれば 409 の ApiError を投げる */
  write(content: string, expectedHash: string | null): Promise<{ hash: string }>;
}

export interface UseDocumentOptions<F extends DocumentFile = DocumentFile> {
  /** 文書の見分け（"<projectId>:<path>" など。替わったら開き直す） */
  key: string;
  source: DocumentSource<F>;
  /** 取り直す SSE の種類（useQuery の refetchOn と同じ形） */
  refetchOn?: QueryOptions<F>["refetchOn"];
  /** 変わったら取り直す値（useQuery の deps。ファイルは Git の状態を取り直した回） */
  deps?: readonly unknown[];
  /** ウィンドウに戻ったら取り直す（既定 true） */
  refetchOnFocus?: boolean;
  /** 保存できたとき（どこから保存しても。⌘⇧S・閉じる前の確かめも） */
  onSaved?(): void;
  /** 書きかけを捨てたとき（どこから捨てても。離れる前の確かめも） */
  onDiscarded?(): void;
  /** 書きかけを保存に残す（渡さなければ残さない） */
  draft?: SettingFamily<DocumentDraft | null>;
  /** この書きかけを残してよいか（置き場の合計の上限など。false なら残せなかったことにする。省けばいつも残す） */
  draftFits?(key: string, draft: DocumentDraft): boolean;
  /** 残せなかったときの知らせの文（残せないと分かったときに 1 回作る。省けば決まった文） */
  draftLostText?(key: string): string;
  /** アプリを終えるときに保存するかを聞くか（UnsavedEntry の exit） */
  exit: UnsavedEntry["exit"];
  /** 未保存の登録簿に出す名前・置き場所（入れ物が UnsavedSurfaceContext で渡していればそちら） */
  title: string;
  surface: string;
  /** 未保存の登録簿の置いたタブ・作業場所のファイル（UnsavedEntry の tab・file） */
  tab?: string;
  file?: UnsavedEntry["file"];
}

export interface DocumentState<F extends DocumentFile = DocumentFile> {
  status: DocumentStatus;
  /** いま読み込んである中身（取り直すと替わる。読み込むまでは undefined） */
  file: F | undefined;
  /** 開いたとき（保存したとき）の中身と指紋（読み込むまでは null） */
  base: DocumentFile | null;
  /** まだ保存していない書きかけがあるか */
  dirty: boolean;
  /** 書き始めの中身（編集の部品を作るときに渡す。読み込むまでは null） */
  initial: string | null;
  /** 編集の部品に中身を入れ直す番号（読み直したら増える） */
  revision: number;
  /** 編集の部品を作り直す番号（書きかけを捨てた・戻したら増える。部品の key に入れ、捨てた文を ⌘Z で戻さない） */
  rebuilt: number;
  /** ほかで変わった（書きかけがあるので読み直していない） */
  changedOnDisk: boolean;
  /** 書きかけを残せなかったときの知らせの文（保存場所の上限など。保存するまで、閉じると消える。残せていれば null） */
  draftLost: string | null;
  error: Error | undefined;
  /** いま書いてある中身（描き直しの合図にはならない） */
  text(): string | null;
  setText(text: string): void;
  /** 保存（変わっていなければ何もしない）。409 なら status を conflict にする（聞かない）。force は指紋なしで上書き。保存できた（要らなかった）か */
  save(o?: { force?: boolean }): Promise<boolean>;
  /** ほかで変わった中身を読み直す（書きかけを捨てる） */
  reload(): Promise<void>;
  /** 書きかけを捨てる（見えている中身も保存したものに戻し、残した書きかけも消す。閉じるときにまた残さない）。返す関数は書きかけを戻す */
  discard(): () => void;
  /** ほかで当てた書き込みを保存の元と書きかけにも当てる（決まりは documentState の rebaseDocument。⌘S が 409 にならない）。当てたら新しい書きかけ、当てなければ null */
  rebase(edit: (text: string) => string, from: string | null, to: string): string | null;
}
