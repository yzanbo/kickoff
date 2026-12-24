// 送る前の新しいチャット（下書き）が、どのウィンドウにあるか。中身はどのウィンドウからも同じ店（composer の newChatDrafts.ts）で読めるが、タブはウィンドウごとの欄にある。
// チャットの別ウィンドウが自分の下書きを知らせ、どの別ウィンドウにもない下書きは、メインのウィンドウにあるものとして扱う。
// メインのウィンドウは、起動したときと別ウィンドウが閉じたときに、どこにもタブのない下書きを自分の欄に戻す（書きかけが、どの画面にも出なくならないように）
import { openPopouts, subscribeOpenPopouts, type OpenPopout } from "@/foundation/ui/navigation/openPopouts";
import { parsePopout } from "@/foundation/ui/navigation/popout";
import { windowBus, type WindowBus } from "@/foundation/ui/navigation/windowBus";
import { MAIN_WINDOW_ID, thisWindowId } from "@/foundation/ui/navigation/windowId";
import { createCell } from "@/foundation/ui/store";
import { addTabBehind, allPanels, closeTab, dispatchPanel, newChatTab, parsePanelKey, restorePanelTabs, subscribePanels, type PanelTab } from "@/features/panel/ui";
import { chatsPanel } from "@/features/chat/ui";
import { discardNewChatDraft, isBlankDraft, newChatDraft, readNewChatDrafts, subscribeNewChatDrafts } from "@/features/composer/ui";
import { draftTabPlaces, type DraftTabPlace } from "@/features/chatPanel/ui/panelFollow";

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** チャットの別ウィンドウ（window はウィンドウの ID）にある下書きのキー（タブが変わったとき・聞かれたとき） */
    windowDrafts: { window: string; keys: readonly string[] };
    /** 別ウィンドウにある下書きを聞く（どのウィンドウも、起動したときに 1 回） */
    windowDraftsWanted: null;
  }
}

// ---- どのウィンドウも: ほかの別ウィンドウにある下書きを覚える ----

const elsewhere = createCell<ReadonlySet<string>>(new Set(), { equals: (a, b) => a.size === b.size && [...a].every((key) => b.has(key)) });
/** このウィンドウが別ウィンドウか（そろえ始めるときに決まる） */
let inPopout = false;

/** ほかのチャットの別ウィンドウにある下書き（変わるまでは同じ集まり） */
export const draftsElsewhere = (): ReadonlySet<string> => elsewhere.get();
export const subscribeDraftsElsewhere = (listener: () => void): (() => void) => elsewhere.subscribe(listener);

/** 開いている別ウィンドウと知らされたもの（ウィンドウの ID → 下書き）から、here のほかのウィンドウにある下書きを決める。開いたばかりでまだ知らせていないウィンドウは、行き先のタブの分 */
const draftsInWindows = (open: readonly OpenPopout[], told: ReadonlyMap<string, readonly string[]>, here: string): Set<string> =>
  new Set(open.flatMap(({ id, route }) => (route.kind === "chats" && id !== here ? (told.get(id) ?? [route.key]) : [])));

/**
 * 別ウィンドウから見た、メインのウィンドウにある下書き（このウィンドウにも、ほかの別ウィンドウにもないもの。メインのウィンドウでは空）。
 * ⇧⌘A に並べ、選んだらメインのウィンドウに開いてもらう。タブのある欄は、作成先のプロジェクトのチャットのパネルとする
 * （ほかの欄へ移してあれば、開くときにメインのウィンドウが見つける）
 */
export function draftPlacesInMain(): DraftTabPlace[] {
  if (!inPopout) return [];
  const own = new Set(draftTabPlaces().map((p) => p.key));
  return readNewChatDrafts().flatMap((d) => (own.has(d.key) || elsewhere.get().has(d.key) ? [] : [{ key: d.key, panel: chatsPanel(d.projectId), showing: false }]));
}

// ---- チャットの別ウィンドウ: 自分の下書きを知らせる ----

/**
 * 自分の下書きを、変わったとき・聞かれたときに知らせる。やめるときは返り値を呼ぶ。
 * タブがない間（移したタブを開く前・最後のタブを閉じてウィンドウが閉じるまで）は知らせない（受けた側は、行き先のタブの分があるものとして待つ）
 */
function announceDrafts(here: string, bus: WindowBus): () => void {
  let last: string | null = null;
  const tell = (again: boolean) => {
    const tabs = [...allPanels()].flatMap(([key, s]) => (parsePanelKey(key)?.surface === "cwin" ? s.tabs : []));
    if (tabs.length === 0) return;
    const keys = tabs.flatMap((t) => (t.kind === "new" ? [t.key] : []));
    const text = JSON.stringify(keys);
    if (text === last && !again) return;
    last = text;
    bus.post("windowDrafts", { window: here, keys });
  };
  tell(false);
  const offs = [subscribePanels(() => tell(false)), bus.on("windowDraftsWanted", () => tell(true))];
  return () => {
    for (const off of offs) off();
  };
}

// ---- メインのウィンドウ: どこにもタブのない下書きを欄に戻す ----

/** 前回残した下書きを、作成先のプロジェクトのチャットのパネルの閉じたタブとして戻し、そのキーを返す（起動したとき。チャットの別ウィンドウにあるものは、知らされたら外す） */
function restoreDraftTabs(): Set<string> {
  const byPanel = new Map<string, PanelTab[]>();
  const drafts = readNewChatDrafts();
  for (const d of drafts) {
    const panel = chatsPanel(d.projectId);
    byPanel.set(panel, [...(byPanel.get(panel) ?? []), newChatTab(d.key)]);
  }
  for (const [panel, tabs] of byPanel) restorePanelTabs(panel, tabs);
  return new Set(drafts.map((d) => d.key));
}

/** 自分で戻した下書き（returned。外したら除く）のうち、別ウィンドウにあると知らされたもの（keys）のタブを外す（下書きは消さない） */
function releaseDrafts(returned: Set<string>, keys: readonly string[]): void {
  const gone = new Set(keys.filter((key) => returned.delete(key)));
  if (gone.size === 0) return;
  for (const { panel, key } of draftTabPlaces()) if (gone.has(key)) closeTab(panel, key, { dismiss: false, keep: true });
}

/** どのウィンドウにもタブのない下書きを、作成先のプロジェクトのチャットのパネルに裏のタブとして戻し、returned に足す。何も入れていないものは、タブを閉じたときと同じに消す */
function takeLeftDrafts(returned: Set<string>): void {
  const own = new Set(draftTabPlaces().map((p) => p.key));
  for (const d of readNewChatDrafts()) {
    if (own.has(d.key) || elsewhere.get().has(d.key)) continue;
    if (isBlankDraft(d)) {
      discardNewChatDraft(d.key);
      continue;
    }
    addTabBehind(chatsPanel(d.projectId), newChatTab(d.key));
    returned.add(d.key);
  }
}

// ---- 起動 ----

/**
 * 下書きが店から消えたら、それを指すタブを閉じる。店はほかのウィンドウと同じ値なので、ほかのウィンドウが消したとき
 * （新しく作ったプロジェクトへ移した・プロジェクトを消した・閉じたウィンドウから戻したあとに、消えた知らせが届いた）、そのままでは中身のないタブだけが残る
 */
const closeTabsOfGoneDrafts = (): (() => void) =>
  subscribeNewChatDrafts(() => {
    for (const [panel, s] of [...allPanels()]) {
      const keys = s.tabs.flatMap((t) => (t.kind === "new" && !newChatDraft(t.key) ? [t.key] : []));
      if (keys.length > 0) dispatchPanel(panel, { type: "close", keys, dismiss: false });
    }
  });

/** ほかのウィンドウとのやり取り（テストは偽物を渡す） */
interface DraftWindowsEnv {
  /** このウィンドウの ID */
  here: string;
  bus: WindowBus;
  /** 開いている別ウィンドウの一覧 */
  popouts: { open(): readonly OpenPopout[]; subscribe(listener: () => void): () => void };
}

const realEnv = (): DraftWindowsEnv => ({ here: thisWindowId(), bus: windowBus, popouts: { open: openPopouts, subscribe: subscribeOpenPopouts } });

/** 下書きの置き場所をウィンドウの間でそろえ始める（どのウィンドウも、パネルの店を入れたあとに 1 回）。やめるときは返り値を呼ぶ */
export function startDraftWindows({ here, bus, popouts }: DraftWindowsEnv = realEnv()): () => void {
  inPopout = here !== MAIN_WINDOW_ID;
  // このウィンドウが自分で戻したもの（起動したとき・別ウィンドウが閉じたとき）。外してよいのはこれだけ（利用者が自分で移してきたタブは、行き違いに届いた古い知らせでは外さない）
  const returned = inPopout ? new Set<string>() : restoreDraftTabs();
  // 閉じたウィンドウの分は捨てる（同じ ID で開き直したウィンドウに、前の分を当てない）
  const told = new Map<string, readonly string[]>();
  let open: readonly OpenPopout[] = [];
  // 一覧と知らせは別の道で届き、どちらが先になるかは決まっていないので、どちらが届いても同じ計算をする
  const refresh = () => {
    const before = open;
    open = popouts.open();
    const closed = before.filter(({ id }) => !open.some((w) => w.id === id));
    for (const { id } of closed) told.delete(id);
    elsewhere.set(draftsInWindows(open, told, here));
    if (inPopout) return;
    releaseDrafts(returned, open.flatMap(({ id }) => told.get(id) ?? []));
    if (closed.some(({ route }) => route.kind === "chats")) takeLeftDrafts(returned);
  };
  const offs = [
    closeTabsOfGoneDrafts(),
    popouts.subscribe(refresh),
    bus.on("windowDrafts", ({ window, keys }) => {
      told.set(window, keys);
      refresh();
    }),
    ...(parsePopout(here)?.kind === "chats" ? [announceDrafts(here, bus)] : []),
  ];
  refresh();
  bus.post("windowDraftsWanted", null);
  return () => {
    for (const off of offs) off();
    elsewhere.set(new Set());
    inPopout = false;
  };
}
