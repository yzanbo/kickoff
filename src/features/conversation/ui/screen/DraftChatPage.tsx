import "./ChatHeaderTitle.css";
import "./DraftChatPage.css";
import "./ChatColumn.css";
import { useContext, useId, useRef, type ReactNode } from "react";
import type { ProviderId } from "@shared/settings/types";
import { cx } from "@/foundation/ui/lib/cx";
import { useChatHeaderItems, useChatHeaderRowHidden } from "@/features/conversation/ui/display/ChatDisplayMenu";
import { ChatHeaderFrame } from "./ChatHeaderFrame";
import { useChatDisplayMenu } from "@/features/conversation/ui/display/useChatDisplayMenu";
import { useForegroundProvider } from "./useForegroundProvider";
import { ChatFontSizeButton } from "@/features/conversation/ui/display/ChatFontSizeButton";
import { TextWidthToggle, useWideText } from "@/features/conversation/ui/display/TextWidthToggle";
import { useAppSettings } from "@/foundation/ui/settings/appSettings";
import { RestrictionNotice } from "./RestrictionNotice";
import { chatRestrictions } from "@shared/chat/restrictionNotice";
import { useIsCommonProject } from "@/features/projects/ui";
import { TabVisibleContext } from "@/features/panel/ui";

/**
 * 送る前のチャット（新しいチャット・新しい子チャットのタブ）の画面の枠。チャットの画面（ChatPane・ChatHeader）と同じ決まりで描く:
 * 見出しの行（隠していれば出さない）・左にバッジ（badges。どれを出すかは呼ぶ側が useChatHeaderItems で決める）・右に道具・会話の横幅（.wide）・
 * 見出しと流れの何もないところの右クリックで「チャットの画面」のメニュー。
 * 道具は会話がなくても効くもの（会話の横幅・会話の文字の大きさ）だけを出す（会話 / 動き・読んでいる指示・検索・ターン数・右の欄の開閉は、会話ができてから）
 */
export function DraftChatPage({ provider, projectId, className, badges, hero, children }: { provider: ProviderId; projectId: number; className?: string; badges: ReactNode; hero: ReactNode; children: ReactNode }) {
  const page = useRef<HTMLDivElement>(null);
  const visible = useContext(TabVisibleContext);
  const draftKey = `draft:${useId()}`;
  // 初回送信を待たず、見出しで選んだ AI の使用状況をステータスバーに出す。裏のタブでは上書きしない。
  const noteForeground = useForegroundProvider(provider, draftKey, visible);
  const [wide] = useWideText();
  const shows = useChatHeaderItems();
  const rowHidden = useChatHeaderRowHidden();
  const menu = useChatDisplayMenu();
  const settings = useAppSettings().data;
  // 共通に作るチャットは、既定をオフにしても制限が効くので知らせない
  const common = useIsCommonProject(projectId);
  return (
    <div
      ref={page}
      className={cx("chat-page chat-panel new-chat", wide && "wide", className)}
      onPointerDownCapture={noteForeground}
      onFocusCapture={noteForeground}
    >
      {rowHidden ? (
        <header className="chat-header collapsed" />
      ) : (
        <ChatHeaderFrame
          onContextMenu={menu.onBlank}
          badges={badges}
          tools={
            <>
              {shows("textWidth") && <TextWidthToggle panel={page} />}
              {shows("fontSize") && <ChatFontSizeButton />}
            </>
          }
        />
      )}
      <div className="timeline" onContextMenu={menu.onBlank}>
        {hero}
      </div>
      <div className="chat-composer">{settings ? <RestrictionNotice draft {...chatRestrictions({ sandbox_enabled: settings.sandbox_enabled_by_default, edit_scope_enabled: settings.edit_scope_enabled_by_default }, common)} /> : <p className="composer-notice small">制限の設定を読み込み中です。</p>}{children}</div>
      {menu.element}
    </div>
  );
}
