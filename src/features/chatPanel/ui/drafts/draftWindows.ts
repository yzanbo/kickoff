// 送る前の新しいチャット（下書き）が、どのウィンドウにあるか。中身はどのウィンドウからも同じ店（composer の newChatDrafts.ts）で読めるが、タブはウィンドウごとの欄にある。
// チャットの別ウィンドウが自分の下書きを知らせ、どの別ウィンドウにもない下書きは、メインのウィンドウにあるものとして扱う。
// メインのウィンドウは、起動したときと別ウィンドウが閉じたときに、どこにもタブのない下書きを自分の欄に戻す（書きかけが、どの画面にも出なくならないように）
import type { Chat } from "@shared/chat/types";
import { onServerEvent } from "@/foundation/ui/api/events";
import { openPopouts, subscribeOpenPopouts, type OpenPopout } from "@/foundation/ui/navigation/openPopouts";
import { parsePopout } from "@/foundation/ui/navigation/popout";
import { windowBus, type WindowBus } from "@/foundation/ui/navigation/windowBus";
import { MAIN_WINDOW_ID, thisWindowId } from "@/foundation/ui/navigation/windowId";
import { createCell } from "@/foundation/ui/store";
import { addTabBehind, allPanels, closeTab, dispatchPanel, newChatTab, parsePanelKey, restorePanelTabs, subscribePanels, type PanelTab } from "@/features/panel/ui";
import { chatsPanel } from "@/features/chat/ui";
import { cutUploads, discardNewChatDraft, holdsFile, isBlankDraft, newChatDraft, readNewChatDrafts, subscribeNewChatDrafts } from "@/features/composer/ui";
import { draftTabPlaces, type DraftTabPlace } from "@/features/chatPanel/ui/panelFollow";
import { draftBecameChat } from "./draftSent";

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** チャットの別ウィンドウ（window はウィンドウの ID）にある下書きのキー（タブが変わったとき・聞かれたとき） */
    windowDrafts: { window: string; keys: readonly string[] };
    /** 別ウィンドウにある下書きを聞く（どのウィンドウも、起動したときに 1 回） */
    windowDraftsWanted: null;
    /** 送ってチャットができたのに残っている下書き（できたと知ったとき・windowDraftsWanted で聞かれたとき。そのタブを持たないウィンドウが知らせる） */
    draftsSent: SentDrafts;
  }
}

/** 送ってチャットができた下書き（下書きのキーと、できたチャット） */
type SentDrafts = readonly (readonly [key: string, chat: Chat])[];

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

// ---- どのウィンドウも: 送ってチャットができた下書きのタブを替える ----

/**
 * チャットができたら、このウィンドウに下書きのタブがあればチャットのタブに替える。なければ、下書きが残っている間は覚えておき（has）、タブが来たら替える
 * （タブのあるウィンドウが替えると下書きも消える。残るのは、送ったウィンドウが替える前に閉じたとき・移した先のウィンドウが開いている途中のとき。
 * 開いている途中のウィンドウには、サーバーの知らせがまだ届かない。知ったときと聞かれたときに伝えれば、どの時点で開いても漏れない）。やめるときは stop を呼ぶ
 */
function followSentDrafts(bus: WindowBus): { has(key: string): boolean; stop(): void } {
  const sent = new Map<string, Chat>();
  const settle = () => {
    for (const [key, chat] of [...sent]) {
      // 替えると下の 2 つの知らせがもう一度ここへ来るので、先に外す
      sent.delete(key);
      if (!draftBecameChat(key, chat) && newChatDraft(key)) sent.set(key, chat);
    }
  };
  const note = (drafts: SentDrafts) => {
    for (const [key, chat] of drafts) sent.set(key, chat);
    settle();
  };
  const offs = [
    onServerEvent("draft_sent", ({ draft_key, chat }) => {
      note([[draft_key, chat]]);
      if (sent.has(draft_key)) bus.post("draftsSent", [[draft_key, chat]]);
    }),
    bus.on("draftsSent", note),
    bus.on("windowDraftsWanted", () => {
      if (sent.size > 0) bus.post("draftsSent", [...sent]);
    }),
    subscribePanels(settle),
    subscribeNewChatDrafts(settle),
  ];
  return {
    has: (key) => sent.has(key),
    stop: () => {
      for (const off of offs) off();
    },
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

/** どのウィンドウにもタブのない下書きを、作成先のプロジェクトのチャットのパネルに裏のタブとして戻し、returned に足す。何も入れていないもの・もう送ったもの（isSent）は消す */
function takeLeftDrafts(returned: Set<string>, isSent: (key: string) => boolean): void {
  const own = new Set(draftTabPlaces().map((p) => p.key));
  for (const d of readNewChatDrafts()) {
    if (own.has(d.key) || elsewhere.get().has(d.key)) continue;
    if (isBlankDraft(d) || isSent(d.key)) {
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
  /** このウィンドウが閉じる（読み込み直す）間際に呼ぶ */
  onLeave(listener: () => void): () => void;
}

function onPageHide(listener: () => void): () => void {
  window.addEventListener("pagehide", listener);
  return () => window.removeEventListener("pagehide", listener);
}

const realEnv = (): DraftWindowsEnv => ({ here: thisWindowId(), bus: windowBus, popouts: { open: openPopouts, subscribe: subscribeOpenPopouts }, onLeave: onPageHide });

/** 下書きの置き場所をウィンドウの間でそろえ始める（どのウィンドウも、パネルの店を入れたあとに 1 回）。やめるときは返り値を呼ぶ */
export function startDraftWindows({ here, bus, popouts, onLeave }: DraftWindowsEnv = realEnv()): () => void {
  inPopout = here !== MAIN_WINDOW_ID;
  // このウィンドウが自分で戻したもの（起動したとき・別ウィンドウが閉じたとき）。外してよいのはこれだけ（利用者が自分で移してきたタブは、行き違いに届いた古い知らせでは外さない）
  const returned = inPopout ? new Set<string>() : restoreDraftTabs();
  const sent = followSentDrafts(bus);
  // 閉じたウィンドウの分は捨てる（同じ ID で開き直したウィンドウに、前の分を当てない）
  const told = new Map<string, readonly string[]>();
  let open: readonly OpenPopout[] = [];
  // このウィンドウの印なのにファイルを持っていないもの（読み込み直す前に始めた・終わったあとに、ほかのウィンドウの古い書き込みで印だけが戻った）は、待っても入らない
  const cutLost = () => cutUploads(({ key, window }) => window === here && !holdsFile(key));
  cutLost();
  // 一覧と知らせは別の道で届き、どちらが先になるかは決まっていないので、どちらが届いても同じ計算をする
  const refresh = () => {
    const before = open;
    open = popouts.open();
    const closed = before.filter(({ id }) => !open.some((w) => w.id === id));
    for (const { id } of closed) told.delete(id);
    elsewhere.set(draftsInWindows(open, told, here));
    if (inPopout) return;
    releaseDrafts(returned, open.flatMap(({ id }) => told.get(id) ?? []));
    if (closed.some(({ route }) => route.kind === "chats")) takeLeftDrafts(returned, sent.has);
  };
  const offs = [
    sent.stop,
    closeTabsOfGoneDrafts(),
    popouts.subscribe(() => {
      refresh();
      // 閉じる間際に知らせられなかった（落ちた）別ウィンドウのアップロードも終わらない（一覧が届いてから見る。届く前は、どの別ウィンドウも閉じて見える）。
      // メインのウィンドウは一覧にないので、別ウィンドウからは閉じたか分からない（次に開いたメインが cutLost で失敗にする）
      cutUploads(({ window }) => window !== here && window !== MAIN_WINDOW_ID && !popouts.open().some((w) => w.id === window));
    }),
    subscribeNewChatDrafts(cutLost),
    // メインのウィンドウを閉じていても、残ったウィンドウが待ち続けないように、閉じるウィンドウが自分の分を失敗にしておく
    onLeave(() => cutUploads(({ window }) => window === here)),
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
