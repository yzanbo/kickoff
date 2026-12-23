// tasks の画面の保存（キーは kickoff:tasks:<名前の kebab>）
import { choice, defineSettings, draftText, family, flag, json, number, single } from "@/foundation/ui/storage";
import { LIST_TABS } from "./storedListTab";
import { parseSectionFolds, type SectionFolds } from "./storedSectionFolds";

/** 開いているタスクの番号（0 = 一覧を見ている。番号は 1 から） */
const openNumber = () => json((v) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : undefined), 0, (v) => v <= 0);

function parseAddDraft(value: unknown) {
  if (!value || typeof value !== "object" || !("text" in value) || !("revision" in value)) return undefined;
  const { text, revision } = value;
  if (typeof text === "string" && text && typeof revision === "string" && revision) return { text, revision };
}

/** 覚えたタブ（欄のタブそのもの。読むのは書いたウィンドウだけで、アプリを閉じるまでなので、見分けだけを確かめる） */
interface WindowTab {
  key: string;
  kind: string;
}
function parseWindowTab(value: unknown): WindowTab | undefined {
  if (!value || typeof value !== "object" || !("key" in value) || !("kind" in value)) return undefined;
  return typeof value.key === "string" && typeof value.kind === "string" ? (value as WindowTab) : undefined;
}

export const storage = defineSettings("tasks", {
  /** プロジェクトごとの、ツールパネルのタスクの画面で開いている 1 件（別ウィンドウとは別に覚える） */
  panelOpen: family(openNumber(), { ids: true }),
  /** プロジェクトごとの、タスクの画面だけの別ウィンドウで開いている 1 件（ツールパネルとは別に覚える: ⌘K の ⌘↵ で開いても、本体のツールパネルを動かさない） */
  windowOpen: family(openNumber(), { ids: true }),
  /** プロジェクトごとの、一覧で最後に見たタブ（ツールパネルと、画面だけの別ウィンドウは別に覚える） */
  panelListTab: family(choice(LIST_TABS, "tasks"), { ids: true }),
  windowListTab: family(choice(LIST_TABS, "tasks"), { ids: true }),
  /** ⚙ の「タスクの頼み方」の保存していない書きかけ（キーは「プロジェクト:種類」。保存した・既定に戻した・プロジェクトを消したら消す。settings/useTaskPrompt.ts） */
  promptDraft: family(draftText(), { ids: true }),
  /** 同じ文を書き直したときも、古い送信結果で消さないように書き込みを区別する */
  addDraft: family(json(parseAddDraft, null, (value) => value === null), { ids: true }),
  /** 1 件の画面の欄の開閉（キーは「プロジェクト:番号」。欄の中の回・リスト・行の開閉は ui:fold） */
  sectionFolds: family(json<SectionFolds | null>(parseSectionFolds, null, (value) => value === null), { ids: true }),
  // タスク関連ウィンドウの左の一覧の幅と、隠しているか（どのタスクでも同じ）
  relatedListWidth: number(240),
  relatedListHidden: flag(false),
  // 外に出したタブのウィンドウが持つタブ（読み込み直しても開き直す。sessionStorage はウィンドウごと）
  relatedWindowTab: single(json<WindowTab | null>(parseWindowTab, null, (value) => value === null), { ids: true, session: true }),
});
