import "./PromptsChip.css";
import { CornerDownLeft, Eraser, History, MessageCircleQuestion } from "lucide-react";
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { keyHints, matchKeyOf, useCommandKeys, withKey } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { pickerKeys } from "@/foundation/ui/kit/keys";
import { hoverSelect, useRovingList } from "@/foundation/ui/kit/list/useRovingList";
import { useChatScreen, useTimelineNav, ChipWord, ComposerChip } from "@/features/chat/ui";
import { chatComposerDraft, focusComposer } from "@/features/composer/ui";
import { useChatHotkey } from "@/features/conversation/ui/chatHotkeys";
import { conversationKeys } from "@/features/conversation/ui/keys";
import { formatMessageTime } from "@/foundation/ui/lib/time";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { usePopover } from "@/foundation/ui/kit/Popover";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import type { PromptEntry } from "./promptHistory";
import { COMPACT_PROMPT_KINDS, CompactPromptMark } from "@/features/compact/ui";

/**
 * チャット欄の上の「指示の履歴 12」（ToDo・サブエージェントと同じピルの列）。押すと、このチャットで自分が送った指示の一覧を上に開く。
 * 呼び方は、入力欄の「続けて指示する」・「送信待ちの指示」にそろえる。
 * 行を押すとその指示へ移って強調し、行の右のボタンで同じ文を入力欄に入れる（もう一度送る・少し直して送る）。
 * 一覧は会話の順（下ほど新しい）で、開いたらいちばん下（入力欄に近い新しい指示）を見せる。圧縮の前後に送った圧縮前指示・圧縮後指示は、文の前に「圧縮前指示」「圧縮後指示」のバッジを付ける。
 * AI からの質問への回答も同じ並びに入れ（読んでいる指示と同じく）、番号の代わりに「質問への回答」のバッジと答えを出す（入力欄には入れない。絞り込みは問いの文でも当たる）。
 * コンテキストの消去（送信待ちの「コンテキストを消去」）も同じ並びに入れ、番号の代わりに「コンテキスト消去」のバッジと「ここから新しい会話」を出す（押すと会話の流れの境目へ移る）。
 * 上の欄で絞り込め、↑↓ で選んで Enter で入力欄に入れる（候補の一覧のキー pickerKeys）・⌘Enter でその指示へ移る（conversationKeys.jumpToPrompt）。
 * チャットにピントがあるときの ⌃R（conversationKeys.openPromptHistory）でも開く（シェルの履歴の検索と同じ。開いている間の ⌃R は 1 つ前の一致へ）
 */
export function PromptsChip({ prompts }: { prompts: PromptEntry[] }) {
  const { root, chatId } = useChatScreen();
  const timeline = useTimelineNav();
  const popover = usePopover();
  const { open, setOpen } = popover;
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  // ピルの数（指示と質問への回答。コンテキストの消去は自分の発言ではないので数えない）
  const count = prompts.filter((p) => !p.cleared).length;
  const q = query.trim().toLowerCase();
  // 質問への回答は、答えだけでなく問いの文でも当てる。コンテキストの消去はバッジの名前でも当てる
  const searchText = (p: PromptEntry) =>
    (p.answers ? [p.label, ...p.answers.map((a) => a.question)].join("\n") : p.cleared ? `${CLEARED_TAG}\n${p.label}` : p.label).toLowerCase();
  const items = q ? prompts.filter((p) => searchText(p).includes(q)) : prompts;
  const close = () => {
    // 絞り込みの欄にピントがあれば、チャット欄に戻す（欄が消えてピントが外れると、次の Esc でパネルが閉じる）
    if (ref.current?.contains(document.activeElement)) focusComposer(chatId);
    setOpen(false);
    setQuery("");
  };
  // 行の右のボタン・Enter: 同じ文を入力欄に入れる（もう一度送る・少し直して送る）。質問への回答・コンテキストの消去は入れずに、そこへ移る
  const reuse = (p: PromptEntry | undefined) => {
    if (p?.answers || p?.cleared) return jump(p);
    if (!p?.text) return;
    close();
    chatComposerDraft(chatId).write({ text: p.text });
    focusComposer(chatId, { end: true });
  };
  // 行・⌘Enter: その指示へ移って強調する
  const jump = (p: PromptEntry | undefined) => {
    if (!p) return;
    close();
    timeline.jumpTo(p.id);
  };
  const nav = useRovingList({ mode: "activeDescendant", keys: items, onPick: reuse });
  // 開いた・絞り込んだら、いちばん新しい（下の）指示を選ぶ
  const selectNewest = useEffectEvent(() => nav.setIndex(items.length - 1));
  useLayoutEffect(() => {
    if (open) selectNewest();
  }, [open, items]);

  // ⌃R（このチャットにピントがあるとき）: 開いて絞り込みの欄にピントを置く（開いていれば 1 つ前の一致へ）
  useChatHotkey(root, conversationKeys.openPromptHistory, (e) => {
    e.preventDefault();
    if (!open) setOpen(true);
    else nav.setIndex((i) => Math.max(i - 1, 0));
  });
  // 説明・案内に添えるキー（キーの登録の一覧のいまのキー。キーがなければ、その分を省く）
  const openKey = useCommandKeys(conversationKeys.openPromptHistory);
  const reuseKey = useCommandKeys(pickerKeys.pick);
  const jumpKey = useCommandKeys(conversationKeys.jumpToPrompt);
  const rowHint = reuseKey ? `行を押すとその指示へ移り、${reuseKey} で入力欄に入れる` : "行を押すとその指示へ移る";
  const searchHints = keyHints([[reuseKey, "入力欄に入れる"], [jumpKey, "その指示へ移る"]]);

  if (prompts.length === 0) return null;
  return (
    <ComposerChip
      ref={ref}
      popover={popover}
      chip={
        <>
          <History size={14} className="chip-icon" aria-hidden />
          <span>
            <ChipWord>指示の履歴 </ChipWord>
            {count}
          </span>
        </>
      }
      title={`このチャットで送った指示の履歴（${[openKey, rowHint].filter(Boolean).join("。")}）`}
      label="指示の履歴"
      className="prompts-popover"
      onToggle={() => (open ? close() : setOpen(true))}
      onClose={close}
    >
      {() => (
        <>
          {/* 絞り込みの欄は、一覧をスクロールしても上に残す行に入れる（欄そのものを貼り付けると、行の余白で欄の枠と高さが崩れる） */}
          <div className="prompts-search">
            <SearchField
              autoFocus
              value={query}
              onChange={setQuery}
              onKeyDown={(e) => {
                // ⌘Enter はその指示へ移る（Enter は候補を決めるキーで入力欄に入れる）
                if (matchKeyOf(e, conversationKeys.jumpToPrompt)) {
                  e.preventDefault();
                  jump(items[nav.index]);
                } else nav.onKeyDown(e);
              }}
              placeholder={withKey("指示を探す", searchHints)}
              label="指示の履歴を探す"
            />
          </div>
          <PromptRows prompts={prompts} items={items} active={nav.index} onHover={nav.setIndex} onJump={jump} onReuse={reuse} />
        </>
      )}
    </ComposerChip>
  );
}

/**
 * 一覧の行（ピルを開いているときだけ描く。行の番号・時刻の文字もこのときだけ作る）。選んでいる行を見せる（開いたときは、いちばん下）
 */
function PromptRows({
  prompts,
  items,
  active,
  onHover,
  onJump,
  onReuse,
}: {
  prompts: PromptEntry[];
  /** 絞り込んだ行 */
  items: PromptEntry[];
  /** 選んでいる行の位置 */
  active: number;
  onHover: (index: number) => void;
  onJump: (p: PromptEntry) => void;
  onReuse: (p: PromptEntry) => void;
}) {
  // 選んでいる行
  const activeRef = useRef<HTMLDivElement>(null);
  // 行に出す番号（会話の中で何番目の指示か。質問への回答・コンテキストの消去は数えない。絞り込んでも変えない）
  const numbers = new Map(prompts.filter((p) => !p.answers && !p.cleared).map((p, i) => [p.id, i + 1]));
  useLayoutEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <>
      {items.length === 0 && <p className="muted small">合う指示はありません</p>}
      {items.map((p, index) => {
        return (
          <div key={p.id} ref={index === active ? activeRef : undefined} className={cx("prompt-row", index === active && "active")} {...hoverSelect(() => onHover(index))}>
            <button type="button" className="prompt-jump" title={rowTitle(p)} onClick={() => onJump(p)}>
              <span className="prompt-index">{numbers.get(p.id)}</span>
              {p.compactKind && <CompactPromptMark kind={p.compactKind} className="compact-prompt-tag tag" look="ring" size={11} />}
              {p.answers && (
                <span className="question-answer-tag tag" data-look="ring">
                  <MessageCircleQuestion size={11} aria-hidden />
                  質問への回答
                </span>
              )}
              {p.cleared && (
                <span className="context-cleared-tag tag" data-look="ring">
                  <Eraser size={11} aria-hidden />
                  {CLEARED_TAG}
                </span>
              )}
              <span className={cx("prompt-text", p.cleared && "muted")}>{p.label}</span>
              <time className="prompt-time">{formatMessageTime(p.at)}</time>
            </button>
            {/* 入力欄に入れられない行（質問への回答・コンテキストの消去・添付だけの指示）も、時刻の位置をそろえるためにボタンの場所を空ける */}
            {!p.text && <span className="prompt-reuse-space" aria-hidden />}
            {p.text && (
              <IconButton
                icon={CornerDownLeft}
                iconSize={13}
                label="入力欄に入れる"
                title="この文を入力欄に入れる（そのまま・少し直して送り直せる）"
                onClick={() => onReuse(p)}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

/** コンテキストの消去の行のバッジの名前 */
const CLEARED_TAG = "コンテキスト消去";

/** 行に乗せたときの説明（質問への回答は問いと答えを 1 問ずつ。圧縮前指示・圧縮後指示はバッジの名前を頭に） */
function rowTitle(p: PromptEntry): string {
  if (p.cleared) return "コンテキストを消去しました（ここから新しい会話。押すと会話の流れの境目へ移ります）";
  if (p.answers) return `質問への回答\n${p.answers.map((a) => `${a.question}\n→ ${a.answer}`).join("\n\n")}`;
  return p.compactKind ? `${COMPACT_PROMPT_KINDS[p.compactKind].label}: ${p.label}` : p.label;
}
