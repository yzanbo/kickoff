import { MessagesSquare, SquarePen, type LucideIcon } from "lucide-react";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useDismiss } from "@/foundation/ui/hooks/useDismiss";
import { popoverKeys } from "@/foundation/ui/kit/keys";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { openAskChild, useMainChat, useViewingChat, knownChat, chatTargetName, quoteComment } from "@/features/chat/ui";
import { appendToDraft } from "@/features/composer/ui";
import { addTargetsOf, askInNewChatOf, chatRoleOf, useChatScreen } from "@/features/chat/ui";
import { eventIdOfRange, selectionWithin } from "./quotable";
import { currentRange, pickedInCode } from "@/features/attachments/ui";
import { SelectionTargetButton } from "./SelectionTargetButton";
import { preloadMessageActions, selectionActions, type SelectionContext } from "./messageActions";
import { selectionAttachButtons } from "./selectionAttachModel";
import { placeAbove, SelectionBox } from "@/foundation/ui/kit/floating/SelectionBox";
import { MAX_ASK_CHILD_QUOTE } from "@/features/childChats/ui";

/** 選んだ範囲（画面の位置と、チャット欄に足す引用。返答なら、描いた表示を Markdown に戻した文も（ノートにするとき）） */
export interface Picked {
  rect: { left: number; top: number; width: number };
  quote: string;
  markdown?: string;
  /** コードの行を選んだとき: 選んだ行のコード（行番号・+- を除いたもの）と行（パスを含めてコピー） */
  code?: { text: string; lines: { from: number; to: number } };
  /** 選んだ文がある行の記録の ID（子チャットで聞くときの、聞いた記録。行の外なら null） */
  eventId?: number | null;
  /** 右の欄・別ウィンドウで「ノート ▾」を出すときの、ノートの出どころのチャット（子チャットならその子、サブエージェントなら足す先のチャット。出さないなら undefined） */
  noteChatId?: number;
}

/** 足す先のボタンの横に置くもの（「ノート ▾」）に渡す操作: hold = メニューを開いている間は消さない / done = 済んだので選択ごと消す */
export interface ExtraControls {
  hold: (hold: boolean) => void;
  done: () => void;
}

/** 選んだ範囲の上のボタン 1 つ（押すと onAdd に引用と選んだ範囲を渡す。icon がなければ「チャットに追加」のアイコン） */
export interface AddTarget {
  label: string;
  title: string;
  icon?: LucideIcon;
  onAdd: (text: string, picked: Picked) => void;
}

/** ボタンを画面の端からはみ出さないように寄せるときの、ボタン 1 つの幅 */
const BUTTON_WIDTH = 140;

/** 選んでいる文が、root の中の「チャットに追加できる所」（会話の流れ・サブエージェントの画面の手順。`data-quotable`）にあれば、その引用と位置 */
function pickedInQuotable(root: Element | null): Picked | undefined {
  const selected = selectionWithin(root, { quotable: true });
  if (!selected) return undefined;
  // 返答の Markdown の表示の中なら Markdown に戻したものも持つ（ノートには書式のまま残す。右クリックの「ノート」と同じ）
  return { rect: selected.range.getBoundingClientRect(), quote: quoteComment(selected.text.trim(), ""), markdown: selected.markdown, eventId: eventIdOfRange(selected.range) };
}

/** 上の機能のボタン（「ノート ▾」。出す先がなければ null） */
function SelectionActions(props: SelectionContext) {
  const buttons = selectionActions();
  if (buttons.length === 0) return null;
  return buttons.map((Button, i) => (
    <Suspense key={i} fallback={null}>
      <Button {...props} />
    </Suspense>
  ));
}

/**
 * チャットの画面の会話の中の文（発言・質問のカード・ツールの行・サブエージェントのカードなど。`data-quotable` の中）を選ぶと、その上にボタンを並べる:
 * 「チャットに追加」（すぐこのチャットの入力欄の文の後ろに引用を足す。何件か足してから、まとめて送れる。送るのは自分で）・
 * 「新しい子チャットで聞く」（引用を入れた子チャットを作り、このチャットの作業を止めずに横で聞く。発言の右クリックと同じ）・
 * 「新しいチャットで聞く」（チャットのタブが入っているパネル・ツールパネルのノートのチャットの中だけ。引用を入力欄に入れた新しいチャット）・「ノート ▾」（SelectionNoteButton。押すとノートへの入れ方のメニュー）。
 * 右の欄・別ウィンドウの中のチャット（子チャット・ノートのチャット）では出さない（SideSelectionAttach が足す先のチャットと両方に足せるボタンを出す）。
 * ツールパネルのノートのチャット（inToolPanel）では「いま見ているチャットに追加・ノートのチャットに追加・新しいチャットで聞く」（＋「ノート ▾」）を出す
 */
export function SelectionAttach() {
  const screen = useChatScreen();
  const { root, chatId, projectId } = screen;
  const viewingChatId = useViewingChat();
  const askInNewChat = askInNewChatOf(screen);
  const inSide = useMainChat() !== null;
  if (inSide) return null;
  const targets = (): AddTarget[] =>
    selectionAttachButtons({
      chatId,
      role: screen.role,
      inToolPanel: screen.host.inToolPanel === true,
      viewingChatId,
      viewingChatName: viewingChatId === null ? "" : chatTargetName(knownChat(viewingChatId)),
      canAskNewChat: askInNewChat !== undefined,
    }).map((button) => {
      if (button.kind === "append") {
        return { label: button.label, title: button.title, onAdd: (text: string) => appendToDraft(button.chatId, text) };
      }
      if (button.kind === "askChild") {
        return {
          label: button.label,
          title: button.title,
          icon: MessagesSquare,
          onAdd: (_text, picked) => openAskChild({ parentId: chatId, eventId: picked.eventId ?? null, quote: (picked.markdown ?? picked.quote).slice(0, MAX_ASK_CHILD_QUOTE) }),
        };
      }
      return { label: button.label, title: button.title, icon: SquarePen, onAdd: (text: string) => void askInNewChat?.({ text, attachments: [] }) };
    });
  return (
    <SelectionAttachBox
      pick={() => pickedInQuotable(root.current)}
      targets={targets}
      extra={(picked, controls) => <SelectionActions projectId={projectId} chatId={chatId} text={picked.markdown ?? picked.quote} onHold={controls.hold} onDone={controls.done} />}
    />
  );
}

/**
 * 右の欄・別ウィンドウ（container の中）で、会話の文（子チャットの流れ・サブエージェントの画面の手順）・差分・ファイルの中身の行を選ぶと、その上に「チャットに追加」を出し、押すとメインのチャット（mainChatId）の入力欄に足す。
 * ボタンの名前は足す先のチャットの名前（「「機能開発」に追加」。ツールパネルの中では「いま見ているチャットに追加」）。
 * 子チャット・ノートのチャットの中で選んだときは、それと、そのチャットに足すボタン（「子チャットに追加」「ノートのチャットに追加」）の 2 つ。
 * ツールパネルのノートのチャットの中はノートのチャット自身の SelectionAttach が 3 つのボタン＋「ノート ▾」を出すので、excludeNoteChat で範囲から外す。
 * 子チャット・サブエージェントの会話の文なら、横に「ノート ▾」も出す（出どころは子チャットならその子、サブエージェントなら足す先のチャット。ノートのチャット・コードの行では出さない）。
 * ノートの本文は NoteSelectionAttach が出す
 */
/**
 * 右の欄・別ウィンドウ・ツールパネルでの選択範囲を決める（SideSelectionAttach から切り出した純粋な手順）。
 * ツールパネルのノートのチャット（excludeNoteChat && role === "note"）は、コードの選択（pickCode）より先に外す
 */
export function pickSideSelection({
  root,
  mainChatId,
  excludeNoteChat,
  selectedChat,
  pickCode = pickedInCode,
  pickQuotable = pickedInQuotable,
}: {
  root: Element | null;
  mainChatId: number;
  excludeNoteChat: boolean;
  selectedChat: { chatId: number; role: ReturnType<typeof chatRoleOf> | null } | undefined;
  pickCode?: (root: Element | null) => Picked | undefined;
  pickQuotable?: (root: Element | null) => Picked | undefined;
}): Picked | undefined {
  if (excludeNoteChat && selectedChat?.role === "note") return undefined;
  const code = pickCode(root);
  if (code) return code;
  const picked = pickQuotable(root);
  if (!picked) return undefined;
  const inner = selectedChat && selectedChat.chatId !== mainChatId ? selectedChat : undefined;
  return inner?.role === "note" ? picked : { ...picked, noteChatId: inner?.chatId ?? mainChatId };
}

export function SideSelectionAttach({ mainChatId, container, excludeNoteChat = false }: { mainChatId: number; container: () => Element | null; excludeNoteChat?: boolean }) {
  const viewingChatId = useViewingChat();
  // 選んだ所の中のチャットの画面（種類も含めて読む）
  const selectedChat = () => {
    const root = container();
    const page = currentRange()?.element?.closest<HTMLElement>(".chat-page[data-chat-id]");
    const chatId = Number(page?.dataset.chatId);
    if (!page || !root?.contains(page) || !Number.isFinite(chatId)) return undefined;
    const chat = knownChat(chatId);
    return { chatId, role: chat ? chatRoleOf(chat) : null };
  };
  // 足す先と別のチャットなら、その ID と種類
  const innerChat = () => {
    const chat = selectedChat();
    return chat && chat.chatId !== mainChatId ? chat : undefined;
  };
  // 会話の文なら、ノートの出どころのチャットも覚える（ノートのチャットの中は除く）。ツールパネルのノートのチャットは丸ごと外す
  const pick = (): Picked | undefined => pickSideSelection({ root: container(), mainChatId, excludeNoteChat, selectedChat: selectedChat() });
  return (
    <SelectionAttachBox
      pick={pick}
      targets={() => {
        const inner = innerChat();
        const mainName = chatTargetName(knownChat(mainChatId));
        const viewing = viewingChatId === mainChatId;
        return addTargetsOf({ chatId: inner?.chatId ?? null, mainChatId, role: inner?.role ?? null, mainName }).map((t) => ({
          label: `${t.kind === "main" && viewing ? "いま見ているチャット" : t.name}に追加`,
          title: `選択部分を引用して、${t.kind === "main" ? mainName : "このチャット"}の入力欄に足します（送るのは自分で）`,
          onAdd: (text: string) => appendToDraft(t.chatId, text),
        }));
      }}
      extra={(picked, controls) => {
        const from = picked.noteChatId;
        const projectId = from === undefined ? undefined : (knownChat(from) ?? knownChat(mainChatId))?.project_id;
        if (from === undefined || projectId === undefined) return null;
        return <SelectionActions projectId={projectId} chatId={from} text={picked.markdown ?? picked.quote} onHold={controls.hold} onDone={controls.done} />;
      }}
    />
  );
}

/**
 * 選んだ範囲の上のボタン（pick が、いま選んでいる範囲が足せる所かを決め、targets が足す先のボタンを決める）。押すとその onAdd に引用を渡す。
 * 別ウィンドウ・右の欄のノートでは、足す先（メインのウィンドウのチャット欄など）を targets で渡す。
 * extra はボタンの横に置くもの（メインの会話の「ノート ▾」）。足す先の ▾（more）・extra のメニューを開いている間（hold）は、外側のクリック・選び直し・スクロールで消さない
 */
export function SelectionAttachBox({
  pick,
  targets,
  extra,
}: {
  pick: () => Picked | undefined;
  targets: () => AddTarget[];
  extra?: (picked: Picked, controls: ExtraControls) => ReactNode;
}) {
  const [shown, setShown] = useState<{ picked: Picked; targets: AddTarget[] }>();
  const [held, setHeld] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const close = () => {
    setShown(undefined);
    setHeld(false);
  };
  const finish = () => {
    window.getSelection()?.removeAllRanges();
    close();
  };
  // 選び終えたとき（マウスを離した・Shift と矢印で選んだ）に見る
  const check = (e: Event) => {
    if (held || boxRef.current?.contains(e.target as Node)) return;
    requestAnimationFrame(() => {
      const picked = pick();
      setShown(picked ? { picked, targets: targets() } : undefined);
    });
  };
  // 上の機能のボタンの部品を先に読む（選んだときに読み込みを待たずに出す）
  useEffect(() => preloadMessageActions(), []);
  useWindowEvent("mouseup", check);
  useWindowEvent("keyup", (e) => e.shiftKey && check(e));
  // スクロールしたら位置がずれるので消す
  useWindowEvent("scroll", () => !held && close(), true, true);
  // 足す先のボタンは小さなポップオーバーと同じキー（popoverKeys.close。既定は Esc）で消す
  const { onKeyDown } = useDismiss(boxRef, close, { enabled: Boolean(shown) && !held, isCloseKey: (e) => matchKeyOf(e, popoverKeys.close) });

  if (!shown) return null;
  const extraNode = extra?.(shown.picked, { hold: setHeld, done: finish });
  const at = placeAbove(shown.picked.rect, BUTTON_WIDTH * (shown.targets.length + (extraNode ? 1 : 0)));
  return (
    <SelectionBox ref={boxRef} at={at} onKeyDown={onKeyDown}>
      {shown.targets.map((target) => (
        <SelectionTargetButton key={target.label} target={target} picked={shown.picked} controls={{ hold: setHeld, done: finish }} />
      ))}
      {extraNode}
    </SelectionBox>
  );
}
