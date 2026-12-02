// タブの中身を作る関数（種類ごとのキーの決め方）。種類の決まり（アイコン・名前・中身）は tabKinds.ts、型は panelTypes.ts
import { normalizeUrl } from "@/foundation/ui/lib/url";
import type { PanelTab, TerminalTarget } from "./panelTypes";

type TabKind = PanelTab["kind"];
type TabOf<K extends TabKind> = Extract<PanelTab, { kind: K }>;

/** 新しいタブ・ペインのキー（"<頭>:<時刻>:<乱数>"。ターミナルのキーは裏のシェルのキーにも使うので、同じ瞬間に 2 つ作っても重ならないよう乱数を添える） */
export const newTabKey = (prefix: "new" | "newChild" | "browser" | "terminal" | "pane") => `${prefix}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;

/** チャットのタブのキー（同じチャットは 1 つのタブ。サイドバーとの連動・カードの選択中もこれで引く） */
export const chatKey = (id: number) => `chat:${id}`;

/** チャットのタブ（focus: 検索結果から開いたときに、スクロールして強調する発言） */
export const chatTab = (chat: { id: number; project_id: number; title?: string }, focus?: number): TabOf<"chat"> => ({
  key: chatKey(chat.id),
  kind: "chat",
  id: chat.id,
  projectId: chat.project_id,
  title: chat.title,
  ...(focus ? { focus } : {}),
});

/** 新しいチャットのタブ（キーは下書きのキー。中身は composer の下書きの店） */
export const newChatTab = (draftKey: string): TabOf<"new"> => ({ key: draftKey, kind: "new" });

/** サブエージェントのタブのキー（同じサブエージェントは、その欄に 1 つのタブ） */
export const agentTabKey = (agentKey: string) => `agent:${agentKey}`;

/** サブエージェントの画面のタブ（チャットの画面の右の欄に開く。agentKey は一覧の行のキー。path は入れ子のときの外側からの道筋） */
export const subagentTab = ({ chatId, agentKey, title, path }: { chatId: number; agentKey: string; title: string; path?: string }): TabOf<"subagent"> => ({
  key: agentTabKey(agentKey),
  kind: "subagent",
  chatId,
  agentKey,
  title,
  ...(path ? { path } : {}),
});

/** 変更のタブのキー（作業場所ごとに、その欄に 1 つのタブ） */
const changesTabKey = (worktree: string | undefined) => `changes:${worktree ?? ""}`;

/** 右の欄に開く変更のタブ（作業場所のコミットしていない変更。focus は移るファイル） */
export const changesTab = ({ chatId, projectId, worktree, focus }: { chatId: number; projectId: number; worktree?: string; focus?: string }): TabOf<"changes"> => ({
  key: changesTabKey(worktree),
  kind: "changes",
  chatId,
  projectId,
  ...(worktree ? { worktree } : {}),
  ...(focus ? { focus, focusAt: Date.now() } : {}),
});

/** ファイルのタブのキー（同じ作業場所の同じファイルは、その欄に 1 つのタブ） */
const fileTabKey = (worktree: string | undefined, path: string) => `file:${worktree ?? ""}:${path}`;

/** 右の欄に開くファイルのタブ（作業場所のファイルの中身。line は目立たせる行） */
export const fileTab = ({ chatId, projectId, worktree, path, line }: Omit<TabOf<"file">, "key" | "kind">): TabOf<"file"> => ({
  key: fileTabKey(worktree, path),
  kind: "file",
  chatId,
  projectId,
  path,
  ...(worktree ? { worktree } : {}),
  ...(line ? { line } : {}),
});

/**
 * ノートのタブのキー（同じノートは、その欄に 1 つのタブ）。置き場（ふつうのノートは省く）があれば「.<置き場>/」を挟み、同じパスのふつうのノートと別のタブにする
 * （ノートのパスは「.」で始まる名前を持てないので重ならない。notes の noteKeyPath と同じ頭。panel は notes より下の機能なので読まずに同じ決まりで書く）
 */
const noteTabKey = (projectId: number, area: TabOf<"note">["area"], path: string) => `note:${projectId}:${area ? `.${area}/` : ""}${path}`;

/** 右の欄に開くノートのタブ */
export const noteTab = ({ chatId, projectId, area, path }: Omit<TabOf<"note">, "key" | "kind">): TabOf<"note"> => ({
  key: noteTabKey(projectId, area, path),
  kind: "note",
  chatId,
  projectId,
  ...(area ? { area } : {}),
  path,
});

/** 子チャットのタブのキー（同じ子チャットは、その欄に 1 つのタブ） */
/** 右の欄の子チャットのタブのキー（「右の欄で表示中」の判定にも使う） */
export const childTabKey = (childId: number) => `child:${childId}`;

/** 右の欄に開く子チャットのタブ */
export const childTab = ({ chatId, childId, projectId, title }: Omit<TabOf<"child">, "key" | "kind">): TabOf<"child"> => ({
  key: childTabKey(childId),
  kind: "child",
  chatId,
  childId,
  projectId,
  title,
});

/** 新しい子チャットのタブ（押すたびに新しいキー。最初の文を送ると childTab に置き換える。中身の意味は PanelTab の newChild） */
export const newChildTab = (target: Omit<TabOf<"newChild">, "key" | "kind">): TabOf<"newChild"> => ({ key: newTabKey("newChild"), kind: "newChild", ...target });

/** ブラウザのタブ（url がなければ空のページで、アドレス欄に入力して開く。押すたびに新しいキー） */
export const browserTab = (url = ""): TabOf<"browser"> => ({ key: newTabKey("browser"), kind: "browser", url, title: "" });

/** ターミナルのタブ（開く場所のフォルダでシェルを始める。どのプロジェクトの作業場所かも覚える） */
export const terminalTab = (target: TerminalTarget): TabOf<"terminal"> => ({ key: newTabKey("terminal"), kind: "terminal", ...target });

/** ターミナルのタブの名前（タブの列と、AI が読むタブの一覧で同じ） */
export const terminalTitle = (t: TerminalTarget) => t.title ?? `ターミナル · ${t.label}`;

/** ブラウザのタブに出すホスト名（URL として読めなければそのまま） */
export function hostOf(url: string): string {
  try {
    return new URL(normalizeUrl(url)).host || url;
  } catch {
    return url;
  }
}
