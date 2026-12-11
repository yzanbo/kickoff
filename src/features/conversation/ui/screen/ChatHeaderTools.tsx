import { GitBranch, MessageSquare, PanelTop } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/conversation/ui/storage";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { useActivityNav, useChatScreen, type ChatShowing } from "@/features/chat/ui";
import { useCell } from "@/foundation/ui/store";
import { useChatHeaderItems, useChatHeaderOrder } from "@/features/conversation/ui/display/ChatDisplayMenu";
import { ChatFontSizeButton } from "@/features/conversation/ui/display/ChatFontSizeButton";
import { TextWidthToggle } from "@/features/conversation/ui/display/TextWidthToggle";

/**
 * チャットの見出しの行の右の道具: 会話 / 動きの切り替え（同じタブの中で見え方を変える。動きの間は、会話だけに効く道具を出さない）・会話の横幅（パネルの大きさは変えず、発言の流れとチャット欄の幅の上限を外す。パネルが狭くて変わらないときは押せない）・
 * 会話の文字の大きさ（押すと 5 段階のメニュー）・読んでいる指示の表示・非表示（出しているかは色で示す。どのチャットでも同じ）・このチャットの中の検索欄（いつもここにあり、⌘F でピントが入る）。
 * チャットの見出しの右クリックの「チャット画面表示」→「見出しに出す項目」で隠した道具は出さない。ただし会話 / 動きは、動きを見ている間は出す（会話へ戻れるように）。
 * 検索欄は見出しが渡す（隠したときは見出しが浮かせて出すので、ここには null）。並びは「見出しに出す項目」で並べ替えた順
 */
export function ChatHeaderTools({ find }: { find: ReactNode }) {
  const { root } = useChatScreen();
  const { show, showing: showingCell } = useActivityNav();
  const showing = useCell(showingCell);
  const [readingPromptHidden, setReadingPromptHidden] = useSetting(storage.settings.readingPromptHidden);
  const shows = useChatHeaderItems();
  const ordered = useChatHeaderOrder();
  const tools: Record<"showing" | "textWidth" | "fontSize" | "sticky" | "find", ReactNode> = {
    showing: (shows("showing") || showing === "activity") && (
        <Segmented<ChatShowing>
          look={null} className="chat-show-toggle"
          label="会話と動き"
          value={showing}
          onChange={(next) => show(next)}
          options={[
            {
              value: "conversation",
              label: "会話",
              icon: MessageSquare,
              tip: "会話（自分の指示と AI の返答の流れ。サブエージェントは流れの中のカード）",
            },
            {
              value: "activity",
              label: "動き",
              icon: GitBranch,
              tip: "動き（メインエージェントとすべてのサブエージェントの動きを、時刻の順に 1 本に並べる）",
            },
          ]}
        />
      ),
    textWidth: shows("textWidth") && <TextWidthToggle panel={root} />,
    fontSize: shows("fontSize") && <ChatFontSizeButton />,
    // 読んでいる指示と検索欄は会話だけに効くので、動きの間は出さない
    sticky: showing === "conversation" && shows("sticky") && (
      <IconButton
        icon={PanelTop}
        label={readingPromptHidden ? "読んでいる指示を表示" : "読んでいる指示を隠す"}
        title={readingPromptHidden ? "読んでいる指示を表示（読んでいる返答の元の指示を上に出す）" : "読んでいる指示を隠す"}
        aria-pressed={!readingPromptHidden}
        className={cx("chat-reading-prompt-toggle", !readingPromptHidden && "on")}
        onClick={() => setReadingPromptHidden(!readingPromptHidden)}
      />
    ),
    find: showing === "conversation" && find,
  };
  return (
    <>
      {ordered(["showing", "textWidth", "fontSize", "sticky", "find"] as const).map((k) => (
        <Fragment key={k}>{tools[k]}</Fragment>
      ))}
    </>
  );
}
