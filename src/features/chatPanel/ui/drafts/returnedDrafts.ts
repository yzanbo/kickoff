// 作業場所の用意の間に取りやめた新しいチャットの文を、画面へ戻す（コアが chat_returned_drafts に置き、受け取った 1 つのウィンドウだけが戻す）。
// どれも、書いてから受け取る（受け取った直後にウィンドウが閉じても失わない）。下書きのキーは戻す内容ごとに 1 つに決め、2 つのウィンドウが同時に作っても同じ下書きになる。
// 新しいチャットの画面へ戻すもの: そのチャットのタブがあるウィンドウが、チャットが消えてタブが閉じる前に、その場で下書きのタブに替える。どこにもなければメインのウィンドウが裏のタブで開く。
// タスクなどから始めたものは、待つ間に入力欄へ書きかけた文だけを同じように救う（written_only。書きかけがなければ、受け取るだけで何も開かない）。
// そのチャットの入力欄へ戻すもの（移ったあと・別の指示を足していたとき）: 画面のあるウィンドウが、なければメインのウィンドウが足す
import type { ReturnedDraft, ReturnedNewChat } from "@shared/chat/returnedDraft";
import { realTimers, type Timers } from "@shared/foundation/time";
import { onServerEvent, onServerOpen } from "@/foundation/ui/api/events";
import { showStickyToast, showToast } from "@/foundation/ui/kit/toast";
import { MAIN_WINDOW_ID, thisWindowId } from "@/foundation/ui/navigation/windowId";
import { appendBlock, chatQueueApi, chatsPanel, forgetChatDrafts, screenOfChat } from "@/features/chat/ui";
import { appendToDraft, chatComposerDraft, createNewChatDraft, draftFiles, draftMoved, hasUploading, newChatComposerDraft, newChatDraft, subscribeNewChatDrafts } from "@/features/composer/ui";
import { mergeAttachments } from "@/features/attachments/ui";
import { addTabBehind, allPanels, chatKey, closeTab, newChatTab, replaceTab } from "@/features/panel/ui";
import { discardDraftSidePanel, returnDraftSidePanel } from "@/features/chatPanel/ui/agents/draftSide";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/chatPanel/ui/storage";
import { draftsElsewhere } from "./draftWindows";

/** ほかのウィンドウにタブ・画面があれば先に受け取れるよう、メインのウィンドウが待つ時間（ミリ秒） */
const MAIN_WAIT_MS = 1_000;

/** 1 回だけ受け取る（ほかのウィンドウが受け取ったあとなら null） */
const takeFromCore = async (id: number): Promise<ReturnedDraft | null> => (await chatQueueApi("POST /api/returned-drafts/:draftId/take", { params: { draftId: id } })).draft;

/** 同じ内容を 2 つのウィンドウが同時に扱わないように、1 つずつ行う */
const oneByOne = <T>(id: number, run: () => Promise<T>): Promise<T> => navigator.locks.request(`kickoff:returned-draft:${id}`, run);

type Written = ReturnType<ReturnType<typeof chatComposerDraft>["read"]>;

const filesOf = (chat: ReturnedNewChat) => draftFiles(chatComposerDraft(chat.from_chat_id)).list();
/** そのチャットの入力欄で、このウィンドウがアップロードしている途中か */
const isUploading = (chat: ReturnedNewChat): boolean => hasUploading(filesOf(chat));
const attachedTo = (chat: ReturnedNewChat) => filesOf(chat).flatMap((f) => f.attachment ?? []);

const isBlank = ({ text, attachments }: Written) => text.trim() === "" && attachments.length === 0;

/** 画面の保存がいっぱいで戻せなかった（コアに残し、次に開いたときにもう一度戻す） */
const UNSAVED = "取りやめた新しいチャットの文を、下書きに戻せませんでした（画面の保存がいっぱいです）。文は残してあるので、要らない下書きや添付を減らしてから、Kickoff を開き直してください";

/** アップロードの途中の添付も一緒に戻せなかった（添付はこのウィンドウしか持っていないので、下書きの保存が空くまでこのウィンドウが待つ） */
const UNSAVED_UPLOAD = "取りやめた新しいチャットの添付を、下書きに戻せませんでした（画面の保存がいっぱいです）。このウィンドウを開いたまま、要らない新しいチャットの下書きを消すと戻ります";

/** 入力欄へ足したが、まだ受け取れていないもの（足すのと受け取るのの間で切れても、もう一度足さずに受け取る。ほかのウィンドウとも同じ値） */
const appended = {
  has: (id: number) => readSetting(storage.settings.returnedAppended).includes(String(id)),
  add: (id: number) => void writeSetting(storage.settings.returnedAppended, [...readSetting(storage.settings.returnedAppended), String(id)]),
  drop: (id: number) => void writeSetting(storage.settings.returnedAppended, readSetting(storage.settings.returnedAppended).filter((i) => i !== String(id))),
};

/** そのチャットの入力欄の後ろに足す。残せなければ、足す前に戻して false */
function appendWhole(chatId: number, { text, attachments }: ReturnedDraft["body"]): boolean {
  const field = chatComposerDraft(chatId);
  const before = field.read();
  appendToDraft(chatId, text, attachments, { focus: false });
  const now = field.read();
  if ((text === "" || now.text !== before.text) && attachments.every((a) => now.attachments.some((b) => b.id === a.id))) return true;
  field.write(before);
  return false;
}

/**
 * 戻す内容から下書きを作り、キーを返す（もうあればそのまま）。written = 用意を待つ間に、そのチャットの入力欄へ書きかけた文（チャットと一緒に消えるので、後ろに足す）。
 * 文は作るときに 1 回で入れる（あとから足すと、同じ下書きを作ったもう 1 つのウィンドウも足して 2 回になる）。残せなければ null（元の書きかけはそのまま）
 */
function draftOf({ id, project_id, body: { text, attachments } }: ReturnedDraft, chat: ReturnedNewChat, written: Written): string | null {
  const key = keyOf(id, chat);
  createNewChatDraft(key, { projectId: project_id }, undefined, {
    text: written.text.trim() === "" ? text : appendBlock(text, written.text),
    attachments: mergeAttachments(attachments, written.attachments),
    group: chat.group_id ?? undefined,
    worktree: chat.worktree_path ?? undefined,
    newWorktree: chat.new_worktree ?? undefined,
    title: chat.title ?? undefined,
    pinned: chat.pinned || undefined,
    task: chat.task ?? undefined,
    seed: chat.github ? { text: "", attachments: [], github: chat.github } : undefined,
    picks: { provider: chat.provider, options: chat.options, restrictions: chat.restrictions },
  });
  if (newChatDraft(key) === undefined) return null;
  // 書きかけに付いて生きるもの（アップロードの途中の添付・要約の案）も、下書きへ移す
  draftMoved(chatComposerDraft(chat.from_chat_id), newChatComposerDraft(key));
  return key;
}

/** 戻す内容から作る下書きのキー（どのウィンドウが作っても同じ） */
const keyOf = (id: number, chat: ReturnedNewChat) => `new:returned:${chat.from_chat_id}:${id}`;

/** そのタブのある、このウィンドウのパネル */
const panelsWith = (tab: string): string[] => [...allPanels()].filter(([, s]) => s.tabs.some((t) => t.key === tab)).map(([panel]) => panel);

interface ReturnedDraftsEnv {
  /** このウィンドウの ID */
  here: string;
  timers: Pick<Timers, "timer">;
  take: (id: number) => Promise<ReturnedDraft | null>;
  /** ほかのウィンドウと重ならないように行う */
  exclusive: <T>(id: number, run: () => Promise<T>) => Promise<T>;
  list: () => Promise<ReturnedDraft[]>;
  /** 片付けずに残ったワークツリーと変更を知らせる（会話はチャットと一緒に消えるので、自分で閉じるまで出しておく） */
  tell: (message: string) => void;
  /** 裏のタブに戻したことを知らせる（しばらくで消える） */
  notify: (message: string) => void;
}

const realEnv = (): ReturnedDraftsEnv => ({ here: thisWindowId(), timers: realTimers, take: takeFromCore, exclusive: oneByOne, list: () => chatQueueApi("GET /api/returned-drafts"), tell: showStickyToast, notify: showToast });

/** 戻す文を受け取り始める（どのウィンドウも、パネルの店と入力欄の下書きを入れたあとに 1 回）。やめるときは返り値を呼ぶ */
export function startReturnedDrafts({ here, timers, take, exclusive, list, tell, notify }: ReturnedDraftsEnv = realEnv()): () => void {
  const main = here === MAIN_WINDOW_ID;
  /** 戻せなかったと知らせたもの（つなぎ直すたびに知らせない） */
  const unsaved = new Set<number>();
  let stopped = false;
  /** やめるときに外すもの */
  const offs: (() => void)[] = [];
  /** このウィンドウで続いているアップロードを、下書きができたところで移す（作ったのがほかのウィンドウだと、このウィンドウの途中の添付を知らない） */
  const bringUploads = (key: string, chat: ReturnedNewChat) => {
    const bring = () => {
      if (newChatDraft(key) === undefined) return;
      off();
      draftMoved(chatComposerDraft(chat.from_chat_id), newChatComposerDraft(key));
    };
    const off = subscribeNewChatDrafts(bring);
    offs.push(off);
    bring();
  };
  /** コアにまだ残っているか（ほかのウィンドウが受け取り終えたものを、作り直さない） */
  const isLeft = async (id: number) => (await list()).some((d) => d.id === id);
  const tellLeftovers = ({ leftovers }: ReturnedNewChat) => leftovers.forEach((message) => tell(message));

  const tellUnsaved = (id: number, uploading = false) => {
    if (!unsaved.has(id)) tell(uploading ? UNSAVED_UPLOAD : UNSAVED);
    unsaved.add(id);
  };

  /**
   * 下書きを残せなかったとき、保存が空いて残せるまで待つ。待つ間は同じ内容の番（exclusive）を持ち続け、アップロードの途中の添付を持つウィンドウが待っていれば、
   * メインのウィンドウに受け取らせない（メインには添付が見えず、戻すものがないと思って受け取ると、添付が黙って消える）。ウィンドウが閉じれば番は離れる
   */
  const waitForSpace = (draft: ReturnedDraft, chat: ReturnedNewChat, written: Written) =>
    exclusive(draft.id, async () => {
      // 待つ間に終わったアップロードは、保存がいっぱいで入力欄の店に入っていないことがあるので、チップの並びから読む
      const save = () => draftOf(draft, chat, { text: written.text, attachments: attachedTo(chat) }) !== null;
      if (!(await isLeft(draft.id)) || save()) return;
      await new Promise<void>((resolve) => {
        const off = subscribeNewChatDrafts(() => {
          if (!save()) return;
          off();
          resolve();
        });
        offs.push(off);
      });
    });

  /** このウィンドウのタブを、その場で下書きのタブに替える（チャットのタブがなければ false）。ほかのウィンドウが先に受け取っていたら、自分のタブだけを閉じる（下書きは、受け取ったウィンドウのタブが指している） */
  const replaceHere = async (draft: ReturnedDraft, chat: ReturnedNewChat, written: Written): Promise<boolean> => {
    const from = chatKey(chat.from_chat_id);
    const panels = panelsWith(from);
    if (panels.length === 0) return false;
    const key = draftOf(draft, chat, written);
    if (key === null) {
      tellUnsaved(draft.id, isUploading(chat));
      return true;
    }
    returnDraftSidePanel(chat.from_chat_id, key);
    for (const panel of panels) replaceTab(panel, from, newChatTab(key));
    // 受け取れたか分からないとき（通信の失敗）は、2 つになることがあっても、消さずに残す
    const taken = await take(draft.id).catch(() => undefined);
    if (taken === null) {
      // 最後のタブを閉じるとウィンドウごと閉じるので、このウィンドウで続いているアップロードが下書きに入るまで待つ
      await draftFiles(newChatComposerDraft(key)).uploaded();
      for (const panel of panelsWith(key)) closeTab(panel, key, { dismiss: false, keep: true });
      discardDraftSidePanel(key);
      return true;
    }
    // 移し終えた書きかけを消す（受け取るまでは、チャットが消えても残してある。chatDrafts.ts）
    tellLeftovers(chat);
    if (taken) forgetChatDrafts(chat.from_chat_id);
    return true;
  };

  const openBehind = async (draft: ReturnedDraft, chat: ReturnedNewChat, written: Written) => {
    if (!(await isLeft(draft.id))) return;
    // 待つ間に書き足していれば、その文を戻す（消えていれば、待つ前に読んだ文）
    const now = chatComposerDraft(chat.from_chat_id).read();
    const key = draftOf(draft, chat, isBlank(now) ? written : now);
    if (key === null) return tellUnsaved(draft.id, isUploading(chat));
    if (!(await take(draft.id))) return;
    if (panelsWith(key).length === 0 && !draftsElsewhere().has(key)) addTabBehind(chatsPanel(draft.project_id), newChatTab(key));
    notify("取りやめた新しいチャットの文を、下書きに戻しました");
    tellLeftovers(chat);
    forgetChatDrafts(chat.from_chat_id);
  };

  /** 戻す文がない（始めた機能が戻し、書きかけもない）: 残ったものだけを知らせる。待つ間に書き足した・ほかのウィンドウがアップロードの途中の添付のために下書きを作っていれば、それを開く */
  const tellOnly = async (draft: ReturnedDraft, chat: ReturnedNewChat, written: Written) => {
    if (newChatDraft(keyOf(draft.id, chat)) !== undefined || !isBlank(chatComposerDraft(chat.from_chat_id).read())) return openBehind(draft, chat, written);
    // 添付を残せずに待っているウィンドウがあれば、その番が終わるまで受け取らない（残せたら下書きがあるので、それを開く）
    await exclusive(draft.id, async () => {
      if (newChatDraft(keyOf(draft.id, chat)) !== undefined) return openBehind(draft, chat, written);
      if (await take(draft.id)) tellLeftovers(chat);
    });
  };

  const toComposer = (draft: ReturnedDraft, chatId: number) =>
    exclusive(draft.id, async () => {
      if (!appended.has(draft.id)) {
        if (!(await isLeft(draft.id))) return;
        if (!appendWhole(chatId, draft.body)) return tellUnsaved(draft.id);
        appended.add(draft.id);
      }
      await take(draft.id);
      appended.drop(draft.id);
    });

  /** メインのウィンドウだけ: ほかのウィンドウが受け取るのを待ってから行う（やめていたら何もしない） */
  const later = async (run: () => Promise<void>): Promise<void> => {
    await new Promise<void>((resolve) => void timers.timer(resolve, MAIN_WAIT_MS));
    if (!stopped) await run();
  };

  /** 同じものが 2 回届いても（知らせと、つなぎ直したときの一覧）よい: 下書きのキーは同じで、受け取れるのは 1 回だけ */
  const settle = async (draft: ReturnedDraft): Promise<void> => {
    try {
      const { chat_id, body } = draft;
      if (chat_id !== null) {
        if (screenOfChat(chat_id)) await toComposer(draft, chat_id);
        else if (main) await later(() => toComposer(draft, chat_id));
      } else if (body.new_chat) {
        const chat = body.new_chat;
        // 待つ前に読む（待つ間に受け取ったほかのウィンドウが、移し終えて消す）
        const written = chatComposerDraft(chat.from_chat_id).read();
        const uploading = isUploading(chat);
        if (uploading) bringUploads(keyOf(draft.id, chat), chat);
        if (chat.written_only && isBlank(written) && !uploading) {
          // 残ったものの知らせは、メインのウィンドウに出す（チャットだけの別ウィンドウは、チャットが消えると閉じる）
          if (main) await later(() => tellOnly(draft, chat, written));
          return;
        }
        const place = async () => {
          if (await replaceHere(draft, chat, written)) return;
          if (main) await later(() => openBehind(draft, chat, written));
          // 途中の添付はこのウィンドウしか知らないので、下書きだけを作って移す（受け取りとタブは、メインのウィンドウに任せる）
          else if (uploading && draftOf(draft, chat, written) === null) tellUnsaved(draft.id, true);
        };
        await place();
        if (!unsaved.has(draft.id)) return;
        await waitForSpace(draft, chat, written);
        await place();
      }
    } catch {
      // 受け取れなかったものはコアに残っている（つなぎ直したときにもう一度読む）
    }
  };
  /** 受け取れたのに答えが届かなかった分の、足した印を外す（足している途中のウィンドウと重ならないように、1 つずつ見る） */
  const forgetAppended = (id: number) => exclusive(id, async () => void ((await isLeft(id)) || appended.drop(id))).catch(() => {});
  const readLeft = () =>
    void list().then(
      (drafts) => {
        drafts.forEach((d) => void settle(d));
        for (const id of readSetting(storage.settings.returnedAppended)) if (!drafts.some((d) => String(d.id) === id)) void forgetAppended(Number(id));
      },
      () => {},
    );

  offs.push(onServerEvent("returned_draft", ({ draft }) => void settle(draft)), ...(main ? [onServerOpen(readLeft)] : []));
  if (main) readLeft();
  return () => {
    stopped = true;
    for (const off of offs) off();
  };
}
