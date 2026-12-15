import { Suspense, useEffect, type MouseEvent, type ReactNode } from "react";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { copyRich } from "@/features/conversation/ui/richCopy";
import { ChatReadToggleItem, useOptionalChatScreen, chatsApi, quoteComment } from "@/features/chat/ui";
import { MessageSquarePlus } from "lucide-react";
import { openAskChild } from "@/features/chat/ui";
import { AddToChatItems } from "./AddToChatItems";
import { menuActions, preloadMessageActions } from "./messageActions";
import { onEditable, quoteBlockAt, selectionWithin } from "./quotable";
import { MAX_ASK_CHILD_QUOTE } from "@/features/childChats/ui";

/** 右クリックした項目の丸ごとの文（選んでいなければ、これを使う。text が空なら、選んだ部分だけを扱う） */
interface QuoteSource {
  text: string;
  /** 項目の呼び名（「メッセージ」「質問」など。「〜全体をコピー」「〜を追加」に使う） */
  noun: string;
  /** 書式付きでコピーするか（AI の返答） */
  rich: boolean;
  /** この発言の記録（子チャットで聞いた位置） */
  eventId: number | null;
}

/** 開いたときに選んでいた部分（text = 選んだ文のまま、markdown = 返答なら Markdown に戻したもの。rich = 書式付きでコピーする） */
interface Selected {
  text: string;
  markdown: string;
  rich: boolean;
}

/**
 * チャットの中の文の右クリックのメニュー（発言・質問のカード・ツールの行・サブエージェントの画面など、どこでも同じ形）。
 * コピーは 3 つ: 「コピー」（選んでいる部分だけ。選んでいなければ押せない）・「〜全体をコピー」（項目の丸ごとの文があるとき）・
 * 「全部のやり取りをコピー」（チャットの画面の中。このチャットの自分の発言と AI の返答を初めからすべて。コアの記録 `GET /api/chats/:id/transcript`）。
 * 書式付き（ほかのアプリに貼っても見出し・表が崩れない。書式を受け取れない所には Markdown の文）でコピーするのは、AI の返答とその選択部分
 * （描いた表示を Markdown に戻してから `selectionToMarkdown`）と、全部のやり取り。
 * いちばん上に「チャットに追加」（AddToChatItems。右の欄・別ウィンドウでは「メインのチャット」の組）、チャットの画面の中なら「新しい子チャットで聞く」「ノート」も
 * 並べ、その下に「issue にする」・いちばん下に「未読にする / 既読にする」（GitHub の新しい issue。ノート・issue は上の機能が messageActions に登録）（どれも選んでいる部分、なければ項目の全体を使う）。リンク・コードブロックの上などでも、Electron の既定のメニューに任せず、この 1 つにそろえる。
 * - openFor(e, source): 発言など、項目が自分で開く（その項目の中で選んでいれば選択部分、なければ項目の全体）
 * - openInRegion(e): 流れ全体（`data-quotable` の入れ物）で受ける。項目が自分のメニューを開いていなければ、選んでいる部分か、
 *   右クリックした所の丸ごと足せるまとまり（`data-quote-text`）で開く。どちらもなければ開かない（開いたかを返す。開かなければ、呼ぶ側がほかのメニューを開ける）
 */
export function useQuoteMenu(extra?: ReactNode) {
  const menu = useContextMenu<{ source: QuoteSource; selected: Selected | null }>();
  const at = menu.menu;
  const screen = useOptionalChatScreen();
  // 上の機能の項目の部品を先に読む（右クリックで読み込みを待たずに出す）
  useEffect(() => preloadMessageActions(), []);
  const copy = (value: string) => void navigator.clipboard.writeText(value).catch(reportFailure("コピーできませんでした"));
  const copyFormatted = (value: string) => void copyRich(value).catch(reportFailure("コピーできませんでした"));
  const copyTranscript = (chatId: number) =>
    void chatsApi
      .chatTranscriptMarkdown(chatId)
      .then((transcript) => copyRich(transcript.markdown))
      .catch(reportFailure("やり取りをコピーできませんでした"));
  const selectedIn = (container: Element, quotable: boolean): Selected | null => {
    // 開いたときの部分を覚える（メニューを開いている間に選択が変わっても、開いたときの部分を使う）
    const selection = selectionWithin(container, { quotable });
    return selection && { text: selection.text, markdown: selection.markdown, rich: selection.rich };
  };
  let element: ReactNode = null;
  if (at) {
    const { source, selected } = at.value;
    const quoted = selected?.markdown || source.text;
    element = (
      <PopupMenu at={at.at} label="文の操作" onClose={menu.close}>
        <AddToChatItems quote={quoteComment(quoted, "")} what={selected ? "選択部分" : source.noun} />
        <MenuItem
          disabled={!selected}
          title={selected ? undefined : "文を選ぶと、選んだ部分だけをコピーできます"}
          command="app.copy"
          onSelect={() => selected && (selected.rich ? copyFormatted(selected.markdown) : copy(selected.text))}
        >
          コピー
        </MenuItem>
        {source.text && <MenuItem onSelect={() => (source.rich ? copyFormatted(source.text) : copy(source.text))}>{source.noun}全体をコピー</MenuItem>}
        {screen && (
          <MenuItem title="このチャットの自分の発言と AI の返答を、初めからすべて Markdown でコピーします" onSelect={() => copyTranscript(screen.chatId)}>
            全部のやり取りをコピー
          </MenuItem>
        )}
        {extra}
        {screen && !screen.host.inToolPanel && (
          <>
            <div className="menu-separator" role="separator" />
            {/* 選んだ文（なければ項目の全体）を引用して、このチャットの作業を止めずに横で聞く */}
            <MenuItem onSelect={() => openAskChild({ parentId: screen.chatId, eventId: source.eventId, quote: quoted.slice(0, MAX_ASK_CHILD_QUOTE) })}>
              <MessageSquarePlus size={14} /> 新しい子チャットで聞く
            </MenuItem>
          </>
        )}
        {/* 上の機能の項目（ノート・issue にする。messageActions） */}
        {screen &&
          menuActions().map((Items, i) => (
            <Suspense key={i} fallback={null}>
              <Items projectId={screen.projectId} chatId={screen.chatId} text={quoted} />
            </Suspense>
          ))}
        {/* このチャットの未読にする / 既読にする（サイドバーの右クリックと同じ。作業中・回答待ちは押せない） */}
        {screen && (
          <>
            <div className="menu-separator" role="separator" />
            <ChatReadToggleItem chatId={screen.chatId} />
          </>
        )}
      </PopupMenu>
    );
  }
  return {
    openFor: (e: MouseEvent, source: QuoteSource) => menu.open(e, { source, selected: selectedIn(e.currentTarget as Element, false) }),
    openInRegion: (e: MouseEvent): boolean => {
      // 発言・ファイルのリンクなど、自分のメニューを開いた所と、書く欄の上は任せる
      if (e.defaultPrevented || onEditable(e.target)) return false;
      const region = e.currentTarget as Element;
      const selected = selectedIn(region, true);
      const block = quoteBlockAt(e.target, region);
      if (!selected && !block) return false;
      menu.open(e, { source: { text: block?.text ?? "", noun: block?.noun ?? "", rich: block?.rich ?? false, eventId: block?.eventId ?? null }, selected });
      return true;
    },
    element,
  };
}

/** 発言（自分の発言・AI の返答）の右クリックのメニュー。rich（AI の返答）ならコピーは書式付き。extra は発言だけの項目（もう一度送る・書き直しなど） */
export function useMessageMenu(
  text: string,
  extra?: ReactNode,
  { rich = false, eventId }: { rich?: boolean; /** この発言の記録（子チャットで聞いた位置） */ eventId?: number } = {},
): { open: (e: MouseEvent) => void; element: ReactNode } {
  const quote = useQuoteMenu(extra);
  return {
    open: (e) => {
      if (text) quote.openFor(e, { text, noun: "メッセージ", rich, eventId: eventId ?? null });
    },
    element: quote.element,
  };
}
