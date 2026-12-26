// ストレージ（Kickoff 関連の使用容量）の型。種類の中身を知っているのはデータの持ち主の機能で、ここには種類の並びと、画面へ出す共通の形だけを置く

/** none = 見るだけ / both = ゴミ箱に入れるか、すぐ完全に消すかを選べる / purge = 完全に消すだけ（作り直せる・取り直せるか、すでにゴミ箱にある） */
type Removal = "none" | "both" | "purge";

interface KindRow {
  id: string;
  label: string;
  removal: Removal;
  /** 中身があるときだけ行を出す（ふだんはないもの） */
  whenPresent: boolean;
  /** 一覧の上に出す説明（なければ null） */
  note: string | null;
}

/** 種類（画面の行と横棒の並び。色もこの順で決まるので、測っている間に入れ替わらない） */
export const STORAGE_KINDS = [
  { id: "chats", label: "チャットの記録", removal: "both", whenPresent: false, note: null },
  { id: "worktrees", label: "ワークツリー", removal: "both", whenPresent: false, note: null },
  { id: "backups", label: "毎日の控え", removal: "none", whenPresent: false, note: "消したチャットの分は、控えが入れ替わると減ります（毎日使えば 3 日ほど）。" },
  { id: "updateBackup", label: "更新前のデータベースの写し", removal: "purge", whenPresent: true, note: null },
  { id: "replaced", label: "戻す前のデータベース", removal: "purge", whenPresent: true, note: null },
  { id: "folderMove", label: "フォルダの引っ越しの控え", removal: "purge", whenPresent: true, note: null },
  { id: "database", label: "使用中のデータベース", removal: "none", whenPresent: false, note: "チャットの記録・ゴミ箱のチャット・まだ返していない空きを除いた残りです。" },
  { id: "trash", label: "ゴミ箱", removal: "purge", whenPresent: false, note: null },
  { id: "uploads", label: "添付", removal: "none", whenPresent: false, note: "チャットを完全に消すと、ほかで使っていない分が一緒に片付きます。減らしたいときは「チャットの記録」から消してください。" },
  { id: "snapshots", label: "ファイルの控え", removal: "none", whenPresent: false, note: "巻き戻しでファイルを元に戻すための控えです。チャットを完全に消すと一緒に片付きます。減らしたいときは「チャットの記録」から消してください。" },
  { id: "notes", label: "ノート", removal: "none", whenPresent: false, note: "ノートの画面で消せます。" },
  { id: "aiTools", label: "AI のツール", removal: "none", whenPresent: false, note: "ターミナルで使った会話も入るので、ここからは消せません。使っていない会話記録は、設定の「ゴミ箱と整理」で片付けられます。" },
  { id: "caches", label: "キャッシュ", removal: "purge", whenPresent: false, note: null },
  { id: "voiceModels", label: "音声モデル", removal: "purge", whenPresent: false, note: null },
  { id: "app", label: "アプリ本体", removal: "none", whenPresent: false, note: null },
  { id: "other", label: "その他", removal: "none", whenPresent: false, note: "ログや止まった会議の録音など、ほかの種類に入らないものです。大事なものを消さないよう、見るだけにしています。" },
] as const satisfies readonly KindRow[];

export type StorageKind = (typeof STORAGE_KINDS)[number]["id"];
export const STORAGE_KIND_IDS = STORAGE_KINDS.map((k) => k.id) as [StorageKind, ...StorageKind[]];
export const storageKindOf = (id: StorageKind): KindRow => STORAGE_KINDS.find((k) => k.id === id)!;

/** trash = ゴミ箱に入れる / purge = すぐ完全に消す */
export const STORAGE_REMOVE_HOWS = ["trash", "purge"] as const;
export type StorageRemoveHow = (typeof STORAGE_REMOVE_HOWS)[number];

export interface StorageItemSize {
  /** 使用量（中身を共有している分も数える） */
  bytes: number;
  /** 消すと空く量（使用量と同じとは限らないものだけ。分からない・使用量と同じなら null） */
  freeable: number | null;
  /** 保存先と違うディスクにあれば、その名前（消してもこの Mac の空きは増えない） */
  disk: string | null;
}

/** 1 つの種類の、いまの大きさと測る様子 */
export interface StorageKindSummary {
  kind: StorageKind;
  /** 保存先と同じディスクの分（まだ測っていなければ null） */
  bytes: number | null;
  /** ほかのディスクの分（合計には入れない） */
  external: { disk: string; bytes: number }[];
  /** 最後に測り終えた時刻（StorageOverview.measured_at と同じ決まりで、この種類だけの分） */
  measured_at: string | null;
  /** 測っている（待っている）か */
  measuring: boolean;
  /** 最後の測りが失敗した（bytes は前の数字） */
  failed: boolean;
  /** 読めなかったファイル・フォルダの数 */
  errors: number;
  /** 消すと空く量を測れず、使用量で数えている */
  freeable_unknown: boolean;
}

/** 画面の全体（測っている間・消している間は、SSE の storage のたびに読み直す） */
export interface StorageOverview {
  kinds: StorageKindSummary[];
  /** 最後に測り終えた時刻（ISO。測っている間は、まだ測り直していないものの前回の時刻。1 度も測っていなければ null） */
  measured_at: string | null;
  removal: StorageRemovalProgress | null;
  notice: StorageNotice | null;
}

export interface StorageRemovalProgress {
  kind: StorageKind;
  total: number;
  finished: number;
}

/** 消し終えた・途中で終わったあとの知らせ（閉じるまで残す） */
export interface StorageNotice {
  text: string;
  /** 残ったものなどと、その理由 */
  details: { label: string; reason: string }[];
}

/** 一覧の 1 行。何の種類でも同じ形にして、画面は種類を知らずに描く（文は持ち主の機能が作る） */
export interface StorageItem {
  /** 登録（StorageSource）の ID。id は登録の中だけで一意 */
  source: string;
  id: string;
  label: string;
  /** まだ測っていなければ null */
  size: StorageItemSize | null;
  /** 名前の下に並べる短い文 */
  facts: string[];
  /** 見出し（StorageItemGroup の id。分けない種類は null） */
  group: string | null;
  /** 消せない理由（消せるなら null。見るだけの種類でも null） */
  blocked: string | null;
  /** blocked を自分で直すためのコマンド（なければ null） */
  command: string | null;
  /** 「すべて選ぶ」に入れず、1 個ずつ選んだときだけ消せる */
  select_alone: boolean;
}

export interface StorageItemGroup {
  id: string;
  label: string;
  /** 見出しに「すべて選ぶ」を出す */
  select_all: boolean;
}

export interface StorageKindDetail {
  kind: StorageKind;
  groups: StorageItemGroup[];
  /** 大きい順 */
  items: StorageItem[];
  /** 一覧の上に出す文（まだ返していない空きの様子など） */
  notes: string[];
}

export interface StorageTarget {
  source: string;
  id: string;
}

/** 確かめに出す、失うもの */
export interface StorageCheckNote {
  tone: "info" | "warning";
  text: string;
  /** 並べる名前（ワークツリーごとの変更の数など） */
  items: string[];
}

/** 選べる足し（コンテナとデータも消すなど。初めは選んでいない） */
export interface StorageRemoveOption {
  id: string;
  label: string;
  note: string;
}

export interface StorageCheck {
  notes: StorageCheckNote[];
  options: StorageRemoveOption[];
  /** 「いつ空くか」の文 */
  frees: Record<StorageRemoveHow, string>;
  /** 見せたときの様子（消すときにそのまま返す。違っていれば消さずに残す） */
  seen: StorageSeen[];
}

export interface StorageSeen extends StorageTarget {
  label: string;
  /** 持ち主だけが読む印（比べるものがなければ null） */
  mark: string | null;
}

export interface StorageCheckBody {
  targets: StorageTarget[];
}

export interface StorageRemoveBody {
  how: StorageRemoveHow;
  targets: StorageSeen[];
  options: string[];
}

export interface StorageMeasureBody {
  /** 省けば全部 */
  kinds?: StorageKind[];
}
