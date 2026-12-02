import "./ChildCallNotice.css";
import { useState } from "react";
import { Minus } from "lucide-react";
import type { Approval } from "@shared/chat/approvalTypes";
import { childCallsOf, type ChildCall } from "@shared/childChats/calls";
import { cardLineOf } from "@shared/childChats/cardModel";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { chatTitle, toolText, useApprovals, useChildChats } from "@/features/chat/ui";
import { answerChild } from "./answerChild";

const NONE: ReadonlySet<string> = new Set();

/** 道筋付きの名前（「セッション期限の原因 › 延長のしくみ」。直接の子なら名前だけ） */
const nameOf = (call: ChildCall<Approval>) => [...call.path, call.chat.title].map(chatTitle).join(" › ");

/** 聞かれていること（カードの 2 行目と同じ決め方: 質問の文・承認の見出しか呼び出し） */
const askOf = (call: ChildCall<Approval>) =>
  cardLineOf({ state: "needs_input", approval: call.approval, card: null, error: null, describeTool: (name, input) => toolText().describeTool(name, input) })?.text ?? "";

/**
 * 親チャットの入力欄の上の、子孫のチャットからの呼びかけ（回答待ち・承認待ち）の知らせ。自動では開かず、ここで知らせる。
 * 来た瞬間は広がって「● 名前　聞かれていること［答える］［─］」を 1 行で見せ、「─」で縮める・親チャットで送る（sentKey が変わる）と、
 * 小さな「● 回答待ち n」に戻る（答えるまで残る。押すとまた広がる）。2 件以上なら「ほか n 件」で全部を並べて選べる。孫からの呼びかけも数える
 */
export function ChildCallNotice({ chatId, sentKey }: { chatId: number; sentKey: number | null }) {
  const childrenOf = useChildChats();
  const calls = childCallsOf(chatId, (id) => childrenOf.get(id), useApprovals());
  // 縮めた呼びかけ（依頼の ID。新しく来た呼びかけは入っていないので、また広がる）
  const [shrunk, setShrunk] = useState(NONE);
  const [sent, setSent] = useState(sentKey);
  const menu = useContextMenu({ align: "start" });
  const all = () => new Set(calls.map((c) => c.approval.id));
  // 答えに行った呼びかけは縮める（右の欄で見えているので、ここでは場所を取らない。答えるまで小さく残る）
  const answer = (call: ChildCall<Approval>) => {
    answerChild(call.chat);
    setShrunk((s) => new Set(s).add(call.approval.id));
  };
  // 親チャットで送ったら、いま出ている呼びかけは縮める（後回しにすると決めたとみなす。開いたときに指示の一覧が届いた分は、送ったことにしない）
  if (sent !== sentKey) {
    setSent(sentKey);
    if (sent !== null) setShrunk(all());
  }
  if (calls.length === 0) return null;
  const lead = calls.find((c) => !shrunk.has(c.approval.id));
  if (!lead) {
    return (
      <button type="button" className="child-call pill compact" data-tip="子チャットが答えを待っています（押すと広げる）" onClick={() => setShrunk(NONE)}>
        <span className="child-call-dot" aria-hidden />
        回答待ち {calls.length}
      </button>
    );
  }
  return (
    <span className="child-call pill" role="status" data-child-call={chatId}>
      <span className="child-call-dot" aria-hidden />
      <span className="child-call-name">{nameOf(lead)}</span>
      <span className="child-call-text" data-tip={askOf(lead)}>
        {askOf(lead)}
      </span>
      <button type="button" className="btn btn-primary" data-size="sm" data-tip="右の欄に子チャットを開いて答える" onClick={() => answer(lead)}>
        答える
      </button>
      {calls.length > 1 && (
        <button type="button" className="link-button child-call-more" aria-haspopup="menu" aria-expanded={menu.isOpen} onClick={menu.toggle}>
          ほか {calls.length - 1} 件
        </button>
      )}
      <IconButton size="xs" icon={Minus} label="小さくする（答えるまで残ります）" onClick={() => setShrunk(all())} />
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="答えを待っている子チャット" ignore={`[data-child-call="${chatId}"] .child-call-more`} onClose={menu.close}>
          {calls.map((call) => (
            <MenuItem key={call.approval.id} className="send-target" onSelect={() => answer(call)}>
              <span className="send-target-text">
                <span>{nameOf(call)}</span>
                <span className="send-target-hint">{askOf(call)}</span>
              </span>
            </MenuItem>
          ))}
        </PopupMenu>
      )}
    </span>
  );
}
