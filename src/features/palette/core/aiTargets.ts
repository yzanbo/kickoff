// AI の探すツール・開くツールの材料の形: チャットの所と画面への頼み方（chat が登録）と、画面の中の 1 件の持ち主（ゴミ箱・Docker・タスク・Git・DB・GitHub）が登録するもの。
// P はチャットのプロジェクトの形（palette は projects より下の機能なので中を見ない。組み立てが決め、chat が引いて渡し、持ち主が読む）
import type { PaletteOpenRequest, ToolViewItem } from "@shared/palette/aiOpen";

/** 頼んだチャットの所（探す範囲と、開く作業場所） */
export interface PaletteChatPlace<P> {
  /** チャットのプロジェクト（chat が所を引くときに確かめたもの。持ち主は引き直さない） */
  project: P;
  projectId: number;
  /** チャットの作業場所のワークツリー（本体は null） */
  worktree: string | null;
  /** チャットの作業場所のフォルダ（本体のフォルダかワークツリー） */
  workdir: string;
  /** 共通のチャット（共通にも出す画面・設定だけを探して開く） */
  common: boolean;
}

/** chat が登録する: チャットの所の引き方と、画面に開く頼みの流し方（頼んだチャットの系譜を足して open_view で） */
export interface PaletteChats<P> {
  /** そのチャットの所（チャット・プロジェクトがなければ throw） */
  place(chatId: number): PaletteChatPlace<P>;
  open(chatId: number, request: PaletteOpenRequest): void;
}

/** 探すツールの 1 件（持ち主が返す。名前とほかの言い方で照合し、item は open_tool_view にそのまま渡させる値） */
export interface PaletteAiHit {
  label: string;
  /** ほかの言い方（名前と同じ重さで見る） */
  words?: readonly string[];
  /** 名前でない手がかり（フォルダ・イメージなど。低く当てる） */
  extras?: readonly string[];
  /** 行に添える文（場所・状態など） */
  hint: string;
  item: string;
}

/** 引いた 1 件（label は答えの文に出す呼び名「コンテナ「db」」） */
export interface ResolvedToolViewItem {
  item: ToolViewItem;
  label: string;
}

/** 画面の中の 1 件の持ち主が、画面ごとに 1 つ登録するもの（プロジェクトを読まない持ち主は P を unknown にする） */
export interface PaletteAiItems<P> {
  /** 受ける画面（ツールパネルの画面の id） */
  view: string;
  /** item の書き方（open_tool_view の説明に並べる。例「タスクの番号（63）」） */
  help: string;
  /** 探すツールで探すもの（ゴミ箱の中身・コンテナだけ。kind は行の頭の種類の呼び名） */
  search?: { kind: string; list(place: PaletteChatPlace<P>): Promise<readonly PaletteAiHit[]> };
  /** AI の渡した item（名前・番号・探すツールの item）を引く（見つからない・AI に見せないものは throw。理由の文は AI に返る） */
  resolve(place: PaletteChatPlace<P>, item: string): Promise<ResolvedToolViewItem>;
}
