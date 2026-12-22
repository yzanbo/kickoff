// 会話の画面がファイルのリンクを使う API（拡張点 chatFileLinks。files が 1 つだけ登録する）。
// 返答のファイルのチップ・ターンの変更カード・ツールの行・変更の別ウィンドウが、押して開く・右クリックのメニューを読む
import { createContext, useContext, type ComponentType, type MouseEvent, type ReactNode } from "react";
import type { ProjectFiles } from "@shared/foundation/fileTypes";
import type { OpenScope } from "@/foundation/ui/navigation/openScope";
import { definePoint } from "@/foundation/ui/points";

/** 作業場所からの相対パスと行 */
export interface ChatFileRef {
  path: string;
  line?: number;
}

/** チャットの中のファイル・変更を開く場所（ツールパネル / 別ウィンドウ） */
export type FileOpenPlace = "toolPanel" | "window";

/** チャットの中のファイルを押して開く API（ChatFileLinksPort の Provider が配る） */
export interface ChatFileLinks {
  /** 作業場所のフォルダ（この中のパスだけをリンクにする） */
  root: string;
  /** 押したとき: 設定の開き先（行の番号があれば中身、コミットしていない変更があれば差分、なければ中身。共通のチャットは設定によらず別ウィンドウ） */
  open: (ref: ChatFileRef) => void;
  /** ツールパネルのファイルで開く（⌘クリック・右クリックのメニュー）。null = ファイルの画面がない（共通のチャット。⌘クリックも open と同じ） */
  openInEditor: ((ref: ChatFileRef) => void) | null;
  /** 変更を開く（focus のファイルの位置へ。ツールパネルなら「変更」でそのファイルを選び、別ウィンドウなら変更の別ウィンドウ） */
  openChanges: (focus?: string) => void;
  /** 押したときの開き先（scope = チャットの画面のある開く範囲。null = 共通のチャットで別ウィンドウを開けないとき） */
  place: FileOpenPlace | "scope" | null;
  /** place が scope のときの、範囲の名前 */
  scopeLabel?: string;
  /** 右クリックのメニュー（開き方・外のアプリ・パスのコピー） */
  showMenu: (e: MouseEvent, ref: ChatFileRef) => void;
}

/** files が作るリンクの元（作業場所のファイルの一覧と開き方。中身は files だけが読む） */
export interface ChatFileSource {}

/** チャットの場所（作業場所のファイルの一覧を読む・開く先） */
export interface ChatFilePlace {
  chatId: number;
  projectId: number;
  worktree: string | undefined;
  /** 作業場所のフォルダ（読めなければ undefined） */
  root: string | undefined;
}

export interface ChatFileLinksPort {
  /** source のリンクを中に配る（Markdown のファイルのパスもこの中で効く）。source がなければリンクにしない */
  Provider: ComponentType<{ source: ChatFileSource | undefined; children: ReactNode }>;
  /** いまの作業場所のリンクの元（version が変わるたびに一覧を読み直す） */
  useSource(place: ChatFilePlace, version: unknown): ChatFileSource | undefined;
  /** 読んだ一覧からリンクの元を作る（作業場所を移す前の作業場所）。scope はチャットの画面のある開く範囲 */
  sourceFor(place: ChatFilePlace & { root: string }, files: ProjectFiles, scope: OpenScope | null): ChatFileSource;
  /** そのときの作業場所がもうないときの元（チップはいまの一覧の名前で出し、押すと tell） */
  goneSource(current: ChatFileSource, root: string | undefined, tell: () => void): ChatFileSource;
}

export const chatFileLinks = definePoint<ChatFileLinksPort>("chatFileLinks");

const NO_FILE_LINKS: ChatFileLinksPort = {
  Provider: ({ children }) => children,
  useSource: () => undefined,
  sourceFor: () => ({}),
  goneSource: (current) => current,
};

/** 登録された API（なければリンクにしない API） */
export const chatFileLinksPort = (): ChatFileLinksPort => chatFileLinks.items()[0] ?? NO_FILE_LINKS;

/** いまの作業場所のリンクの元（登録がなければ undefined。部品は API の useSource を直に呼ばずにこれを呼ぶ） */
export function useChatFileSource(place: ChatFilePlace, version: unknown): ChatFileSource | undefined {
  return chatFileLinksPort().useSource(place, version);
}

/** 配る入れ物（files の Provider が値を入れる） */
export const ChatFileLinksContext = createContext<ChatFileLinks | undefined>(undefined);

/** チャットの中のファイルのリンク（チャットの外・登録がなければ undefined = リンクにしない） */
export const useChatFileLinks = (): ChatFileLinks | undefined => useContext(ChatFileLinksContext);

/** 押したとき: ⌘ を押しながらならツールパネルのファイル（なければ open）、そうでなければ open（設定の開き先） */
export function openByClick(links: ChatFileLinks, e: MouseEvent, ref: ChatFileRef) {
  if (e.metaKey && links.openInEditor) links.openInEditor(ref);
  else links.open(ref);
}

/** 押せるファイルの説明の文（target はファイルの名前。diff: 変わったファイルなら差分を開くことも添える。開く範囲ではいつも中身を開くので添えない） */
export function fileLinkTitle({ place, scopeLabel, toolPanelFiles }: Pick<ChatFileLinks, "place" | "scopeLabel"> & { toolPanelFiles: boolean }, target: string, { diff = false } = {}): string {
  if (place === null) return `${target}（右クリックでパスのコピーなど）`;
  if (place === "scope") return `${target} を${scopeLabel}で開く（右クリックでほかの開き方）`;
  const hint = toolPanelFiles ? "⌘クリックでツールパネルのファイル・右クリックでほかの開き方" : "右クリックでパスのコピーなど";
  return `${target} を${place === "window" ? "別ウィンドウ" : "ツールパネル"}で開く（${diff ? "変わっていれば差分。" : ""}${hint}）`;
}

/** 配られたリンクの説明の文（ツールの行・変更カード） */
export const chatFileTitle = (links: ChatFileLinks, target: string, options?: { diff?: boolean }): string => fileLinkTitle({ ...links, toolPanelFiles: links.openInEditor !== null }, target, options);
