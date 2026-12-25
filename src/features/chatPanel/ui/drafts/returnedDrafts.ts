// 作業場所の用意の間に取りやめた新しいチャットの文を、画面へ戻す（コアが chat_returned_drafts に置き、受け取った 1 つのウィンドウだけが戻す）。
// 新しいチャットの画面へ戻すもの: そのチャットのタブがあるウィンドウが、チャットが消えてタブが閉じる前に、その場で下書きのタブに替える。どこにもなければメインのウィンドウが裏のタブで開く。
// タスクなどから始めたものは、待つ間に入力欄へ書きかけた文だけを同じように救う（written_only。書きかけがなければ、受け取るだけで何も開かない）。
// そのチャットの入力欄へ戻すもの（移ったあと・別の指示を足していたとき）: 画面のあるウィンドウが、なければメインのウィンドウが足す
import type { ReturnedDraft, ReturnedNewChat } from "@shared/chat/returnedDraft";
import { realTimers, type Timers } from "@shared/foundation/time";
import { onServerEvent, onServerOpen } from "@/foundation/ui/api/events";
import { showStickyToast, showToast } from "@/foundation/ui/kit/toast";
import { MAIN_WINDOW_ID, thisWindowId } from "@/foundation/ui/navigation/windowId";
import { chatQueueApi, chatsPanel, forgetChatDrafts, screenOfChat } from "@/features/chat/ui";
import { appendDraft, appendToDraft, chatComposerDraft, createNewChatDraft, discardNewChatDraft, newChatComposerDraft } from "@/features/composer/ui";
import { addTabBehind, allPanels, chatKey, newChatTab, newTabKey, replaceTab } from "@/features/panel/ui";
import { returnDraftSidePanel } from "@/features/chatPanel/ui/agents/draftSide";

/** ほかのウィンドウにタブ・画面があれば先に受け取れるよう、メインのウィンドウが待つ時間（ミリ秒） */
const MAIN_WAIT_MS = 1_000;

/** 1 回だけ受け取る（ほかのウィンドウが受け取ったあとなら null） */
const takeFromCore = async (id: number): Promise<ReturnedDraft | null> => (await chatQueueApi("POST /api/returned-drafts/:draftId/take", { params: { draftId: id } })).draft;

type Written = ReturnType<ReturnType<typeof chatComposerDraft>["read"]>;

const isBlank = ({ text, attachments }: Written) => text.trim() === "" && attachments.length === 0;

/** 戻す内容から下書きを作り、キーを返す。written = 用意を待つ間に、そのチャットの入力欄へ書きかけた文（チャットと一緒に消えるので、後ろに足す） */
function draftOf({ project_id, body: { text, attachments } }: ReturnedDraft, chat: ReturnedNewChat, written: Written): string {
  const key = newTabKey("new");
  createNewChatDraft(key, { projectId: project_id }, undefined, {
    text,
    attachments,
    group: chat.group_id ?? undefined,
    worktree: chat.worktree_path ?? undefined,
    newWorktree: chat.new_worktree ?? undefined,
    title: chat.title ?? undefined,
    pinned: chat.pinned || undefined,
    task: chat.task ?? undefined,
    seed: chat.github ? { text: "", attachments: [], github: chat.github } : undefined,
    picks: { provider: chat.provider, options: chat.options, restrictions: chat.restrictions },
  });
  if (!isBlank(written)) appendDraft(newChatComposerDraft(key), written.text, written.attachments);
  return key;
}

/** そのタブのある、このウィンドウのパネル */
const panelsWith = (tab: string): string[] => [...allPanels()].filter(([, s]) => s.tabs.some((t) => t.key === tab)).map(([panel]) => panel);

interface ReturnedDraftsEnv {
  /** このウィンドウの ID */
  here: string;
  timers: Pick<Timers, "timer">;
  take: (id: number) => Promise<ReturnedDraft | null>;
  list: () => Promise<ReturnedDraft[]>;
  /** 片付けずに残ったワークツリーと変更を知らせる（会話はチャットと一緒に消えるので、自分で閉じるまで出しておく） */
  tell: (message: string) => void;
}

const realEnv = (): ReturnedDraftsEnv => ({ here: thisWindowId(), timers: realTimers, take: takeFromCore, list: () => chatQueueApi("GET /api/returned-drafts"), tell: showStickyToast });

/** 戻す文を受け取り始める（どのウィンドウも、パネルの店と入力欄の下書きを入れたあとに 1 回）。やめるときは返り値を呼ぶ */
export function startReturnedDrafts({ here, timers, take, list, tell }: ReturnedDraftsEnv = realEnv()): () => void {
  const main = here === MAIN_WINDOW_ID;
  /** 受け取り中・待っているもの（知らせと、つなぎ直したときの一覧の両方で届いても 1 回だけ扱う） */
  const handling = new Set<number>();
  let stopped = false;
  const tellLeftovers = ({ leftovers }: ReturnedNewChat) => leftovers.forEach((message) => tell(message));

  /** このウィンドウのタブを、その場で下書きのタブに替える（チャットのタブがなければ false）。ほかのウィンドウが先に受け取っていたら、作った下書きを消す（タブも閉じる） */
  const replaceHere = async (draft: ReturnedDraft, chat: ReturnedNewChat, written: Written): Promise<boolean> => {
    const from = chatKey(chat.from_chat_id);
    const panels = panelsWith(from);
    if (panels.length === 0) return false;
    const key = draftOf(draft, chat, written);
    returnDraftSidePanel(chat.from_chat_id, key);
    for (const panel of panels) replaceTab(panel, from, newChatTab(key));
    // 受け取れたか分からないとき（通信の失敗）は、2 つになることがあっても、消さずに残す
    const taken = await take(draft.id).catch(() => undefined);
    if (taken === null) {
      discardNewChatDraft(key);
      return true;
    }
    // 移し終えた書きかけを消す（受け取るまでは、チャットが消えても残してある。chatDrafts.ts）
    tellLeftovers(chat);
    if (taken) forgetChatDrafts(chat.from_chat_id);
    return true;
  };

  /** 戻す文がない（始めた機能が戻し、書きかけもない）: 残ったものだけを知らせる */
  const tellOnly = async (draft: ReturnedDraft, chat: ReturnedNewChat) => {
    if (await take(draft.id)) tellLeftovers(chat);
  };

  const openBehind = async (draft: ReturnedDraft, chat: ReturnedNewChat, written: Written) => {
    if (!(await take(draft.id))) return;
    addTabBehind(chatsPanel(draft.project_id), newChatTab(draftOf(draft, chat, written)));
    showToast("取りやめた新しいチャットの文を、下書きに戻しました");
    tellLeftovers(chat);
    forgetChatDrafts(chat.from_chat_id);
  };

  const toComposer = async (draft: ReturnedDraft, chatId: number) => {
    if (await take(draft.id)) appendToDraft(chatId, draft.body.text, draft.body.attachments, { focus: false });
  };

  /** メインのウィンドウだけ: ほかのウィンドウが受け取るのを待ってから行う（やめていたら何もしない） */
  const later = async (run: () => Promise<void>): Promise<void> => {
    await new Promise<void>((resolve) => void timers.timer(resolve, MAIN_WAIT_MS));
    if (!stopped) await run();
  };

  const settle = async (draft: ReturnedDraft): Promise<void> => {
    if (handling.has(draft.id)) return;
    handling.add(draft.id);
    try {
      const { chat_id, body } = draft;
      if (chat_id !== null) {
        if (screenOfChat(chat_id)) await toComposer(draft, chat_id);
        else if (main) await later(() => toComposer(draft, chat_id));
      } else if (body.new_chat) {
        const chat = body.new_chat;
        // 待つ前に読む（待つ間に受け取ったほかのウィンドウが、移し終えて消す）
        const written = chatComposerDraft(chat.from_chat_id).read();
        if (chat.written_only && isBlank(written)) {
          // 残ったものの知らせは、メインのウィンドウに出す（チャットだけの別ウィンドウは、チャットが消えると閉じる）
          if (main) await later(() => tellOnly(draft, chat));
        } else if (!(await replaceHere(draft, chat, written)) && main) await later(() => openBehind(draft, chat, written));
      }
    } catch {
      // 受け取れなかったものはコアに残っている（つなぎ直したときにもう一度読む）
    } finally {
      handling.delete(draft.id);
    }
  };
  const readLeft = () => void list().then((drafts) => drafts.forEach((d) => void settle(d)), () => {});

  const offs = [onServerEvent("returned_draft", ({ draft }) => void settle(draft)), ...(main ? [onServerOpen(readLeft)] : [])];
  if (main) readLeft();
  return () => {
    stopped = true;
    for (const off of offs) off();
  };
}
