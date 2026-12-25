import "./QueuedMessages.css";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { observeSize } from "@/foundation/ui/hooks/useSizeObserver";
import type { ChatLive, QueueState } from "@shared/chat/chatLive";
import { isGatedMessage } from "@shared/chat/queueActions";
import { isMoveRow, reservedRowOf } from "@shared/chat/reservation";
import { ReservationRow } from "@/features/queue/ui/reservation/ReservationRow";
import { RestartResumeConfirm } from "@/features/queue/ui/restartResume/RestartResumeConfirm";
import { QueuedEditor } from "./QueuedEditor";
import { QueuedHead } from "./QueuedHead";
import { QueuedRow } from "./QueuedRow";
import { QueuedStopLine } from "./QueuedStopLine";
import { QueuedPauseNotice } from "./QueuedPauseNotice";
import { QueuedSendingRow } from "./QueuedSendingRow";
import { QueueActionsContext, type QueueActions } from "./queueContext";
import { queuedListItems, queuedShape } from "./queuedListModel";
import { useQueue } from "./useQueue";
import { useQueueDrag } from "./useQueueDrag";
import { useQueuedEdits } from "./useQueuedEdits";
import { useQueueSelection } from "./useQueueSelection";
import { useAskInNewChat } from "./askInNewChat";
import { useAskInChildChat } from "./askInChildChat";
import { useChatScreen } from "@/features/chat/ui";
import { cx } from "@/foundation/ui/lib/cx";
import { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";
import { composerSettings } from "@/features/composer/ui";

/** 一覧の高さの上限の初め（5 件ほど）と、つまみで縮められる下限（1 件ほど） */
const MIN_LIST_HEIGHT = 36;

/**
 * 作業中に送った次の指示の待ちの列（チャット欄のすぐ上）。いまの作業が終わったら（止めた・失敗したときも）先頭から順に送る。並べ替え・消す・すぐ送る（作業中なら止めずに、いまのやり取りに伝える）ができる。
 * 見出しに送信待ちの数、行に添付（1 つ目のサムネイルと、ほかの数）を出す。5 件ほどを超えたら一覧の中でスクロールし（上端のつまみのドラッグで高さを変えられ、見出しの「すべて表示」でスクロールさせずにすべて出せる）、狭い欄では ↑↓ とボタンの文字を隠す（右クリックのメニューに同じ操作がある）。
 * ⌘ / Shift ＋クリックで行を選ぶと、選んだものだけをまとめて送る・消す・いちばん上か下へ移せる（見出しと右クリック。Esc でやめる）。
 * 行は左のつまみのドラッグでも並べ替えられる（↑↓ のボタンと同じ。文は選んでコピーできる）。行のダブルクリックで書き直す。
 * 見出しの右の操作は、追加（一時停止・圧縮・コンテキスト消去）｜ 送り方（自動で送る・すべて送る）｜ すべて消す のまとまりに分ける（QueuedHeadTools。狭ければまとまりごと 2 行目へ）。
 * 一時停止の線（指示とは別の行。ドラッグで動かせ、1 件目の上にも置ける）まで自動で送ったら、残りは止めておく。
 * 「会話を圧縮」「コンテキストを消去」の行（見出しの「＋追加」でいちばん下に、行の右クリックの「このあとで…」でその指示のすぐあとに足す）まで来たら、
 * 会話を圧縮する・コンテキストを消して新しい会話にしてから次を送る。
 * 列が空でも、いまの作業が終わったら止める印があれば、その予定の 1 行（QueuedPauseNotice）を出す。
 * 行の右クリックの「この指示のあとで止める」でも付けられる。
 * 見出しの「自動で送る / 止めています」で、いまの作業が終わったときに先頭を自動で送るか、送らずに止めておくかを切り替える
 * （チャットごと。止めておくと、行の「すぐ送る」で 1 件ずつ送れる。送り終えて列が空になったら、自動で送るに戻る）。
 * 初めは畳み、「送信待ち n 件・止める位置・次: 次に送る指示の初めの行」の 1 行だけにする（ためるほど流れが狭くなるため。見出しを押すと開き、どのチャットでも同じに覚える）。
 * 作業場所を移す予約の行（ReservationRow）だけは、畳んでいても見出しの下に出す（用意の様子と、人の答えを待っていることを見落とさないため）。
 * 入力欄のすぐ上に区切り線だけでつなげ、1 枚の枠に見せる（QueuedMessages.css）
 */
export function QueuedMessages({
  queue,
  busy,
  childChats,
  resume,
}: {
  /**
   * 送信待ちの様子（作業中の様子の queue）。stops は一時停止の印の位置（0 = 1 件目の上、n = n 件目のあと。いくつでも）、
   * waiting_edit はコアが次の指示の書き直しが終わるのを待っているか（作業は終わり、送信の準備ができている）
   */
  queue: QueueState;
  busy: boolean;
  /** 右クリックの「子チャットで開く / 移す」を出すか（ノートのチャット・アーカイブ済みでは子チャットを作れない） */
  childChats: boolean;
  /** 起動したときの再開の確かめで送信待ちを聞いている（前回の終了で残った。決めるまでコアは送らない。上に再開の確かめを出す。送信待ちを聞いていなければ null） */
  resume: ChatLive["restart_resume"];
}) {
  const { chatId } = useChatScreen();
  // 並べ替え・印の線は、API がコアの応答より先に出す（出す並びは先回りのものになることがある）。送った指示は、発言を記録するまでコアが「送信中」で配る
  const { c, view } = useQueue(chatId, queue);
  const { sending } = queue;
  const { messages, stops } = view;
  const [collapsed, setCollapsed] = useSetting(storage.settings.collapsed);
  // チャット欄のコンパクト表示は、送信待ちにも効かせる（文字・余白・ボタンを小さく。QueuedMessages.css）
  const [compact] = useSetting(composerSettings.compact);
  // 中でスクロールさせずにすべて出すか（どのチャットでも同じに覚える）と、いま中でスクロールするほど溜まっているか
  const [expanded, setExpanded] = useSetting(storage.settings.expanded);
  const listRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  /**
   * 一覧の高さの上限（上端のつまみのドラッグで変える。上へ動かすほど高く、いま見えている高さから。上限は画面の高さの 6 割。
   * ダブルクリックで元の高さ）。ドラッグ中は描き直さず、style だけ書き換える。高さを決めたら、すべて表示はやめる（決めた高さで中をスクロールさせる）
   */
  const resize = useDragSize({
    setting: storage.settings.height,
    axis: "y",
    edge: "start",
    min: MIN_LIST_HEIGHT,
    max: () => Math.max(MIN_LIST_HEIGHT, Math.round(window.innerHeight * 0.6)),
    write: "maxHeight",
    pane: listRef,
    onChange: () => setExpanded(false),
  });
  // ⌘ / Ctrl ＋クリックで 1 件ずつ、Shift ＋クリックで範囲を選ぶ（選んだものだけ、まとめて送る・消す・移す。Esc でやめる）
  const selection = useQueueSelection(messages);
  // ドラッグ: 指示の並べ替えと、一時停止の印の移動
  const dnd = useQueueDrag(messages, stops, c);
  // 右クリックの「新しいチャットで聞く / 移す」（パネルの外では出さない）・「子チャットで開く / 移す」（会話を引き継ぐ / 新しく始めるを選ぶ）
  const ask = { newChat: useAskInNewChat(messages, c), child: useAskInChildChat(messages, childChats, c) };
  // 書き直す欄（いくつでも同時に開ける。指示ごとに書いている途中の文を持つ）
  const edit = useQueuedEdits(chatId, messages, listRef, c, { active: !collapsed });
  // 一覧の高さが上限を超えたか（超えたときだけ「すべて表示」を出す。すべて出している間は「縮める」を出したまま）
  const measureOverflow = useEffectEvent(() => {
    const el = listRef.current;
    setOverflowing(Boolean(el && !expanded && el.scrollHeight > el.clientHeight + 1));
  });
  useLayoutEffect(() => {
    measureOverflow();
  }, [messages, edit.edits, edit.editHeight, collapsed, expanded, resize.size]);
  const shape = queuedShape(messages.length, sending.length, busy, stops);
  // 幅が変わって行が折り返したときも測り直す
  const listShown = shape === "list" && !collapsed;
  useEffect(() => (listShown && listRef.current ? observeSize(listRef.current, () => measureOverflow()) : undefined), [listShown]);
  // 空のときは出さない。いまの作業が終わったら止める印だけがあれば、その予定の 1 行だけ出す
  if (shape !== "list") return shape === "pause" ? <QueuedPauseNotice compact={compact} onCancel={() => void c.run({ op: "set_stops", stops: [] })} /> : null;
  const reserved = collapsed ? reservedRowOf(messages) : null;
  const actions: QueueActions = { chatId, c, view, selection, edit, dnd, open: () => setCollapsed(false), ask };
  // 次に送る指示（1 件目）を書き直していて、作業は終わり、コアが書き直しが終わる（保存・やめる・一覧をたたむ）のを待っている = 送信の準備ができている。
  // 案内は見出しに 1 か所だけ出す（送れなかったなど、ほかの理由で止まっているとき・作業中は出さない）
  // ノートの準備を待つ間は、書き直しを保存しても送らないので、待つ理由のほうを出す
  const noteWait = queue.waiting === "note" ? queue.note_wait : null;
  const readyForEdit = noteWait === null && !collapsed && messages.length > 0 && Boolean(edit.edits[messages[0].id]) && queue.waiting_edit && !busy && !view.paused;

  return (
    <QueueActionsContext.Provider value={actions}>
      <div className={cx("queued-messages", collapsed && "collapsed", resize.resizing && "resizing", compact && "compact")} aria-label="送信待ちの指示">
        {!collapsed && <div className="queued-resizer" aria-label="送信待ちの一覧の高さ" {...resize.handle} />}
        {/* 起動したときの再開の確かめで送信待ちを聞いている間は、畳んでいても上に再開の確かめを出し、その場で決められるようにする */}
        {resume && <RestartResumeConfirm chatId={chatId} resume={resume} />}
        <QueuedHead
          busy={busy}
          collapsed={collapsed}
          onToggle={() => {
            // たたむときは書き直しをやめ、書いている途中の文も捨てる（見えないところで書き直し中のまま、次の指示を止め続けないため）
            if (!collapsed) edit.discardAll();
            setCollapsed(!collapsed);
          }}
          expanded={expanded}
          onExpand={() => setExpanded(!expanded)}
          overflowing={overflowing}
          sending={sending.length}
          readyForEdit={readyForEdit}
          held={resume !== null || queue.waiting === "trust" || queue.waiting === "workplace"}
          noteWait={noteWait}
        />
        {reserved && <ReservationRow message={reserved} index={messages.indexOf(reserved)} count={messages.length} busy={busy} queue={queue} alone />}
        {/* 増えてもチャット欄を押し上げすぎないよう、決めた高さ（初めは 5 件ほど）を超えたら中でスクロールする */}
        {!collapsed && (
          <div ref={listRef} className="queued-list" style={{ maxHeight: expanded ? "none" : Math.max(resize.size, edit.editHeight) }}>
            {/* 送った指示（チャット欄に出たら消える。操作はない） */}
            {sending.map((m) => (
              <QueuedSendingRow key={`sending-${m.id}`} message={m} withGrip={messages.length > 1} />
            ))}
            {/* 一時停止の線（指示とは別の行。1 件目の上・すべて送ったあとにも置ける。同じ位置に何本もあれば本数ぶん重ねる）と行・書き直す欄 */}
            {queuedListItems(messages, stops, (id) => Boolean(edit.edits[id])).map((item) => {
              if (item.kind === "stop") return <QueuedStopLine key={`stop-${item.at}-${item.nth}`} at={item.at} nth={item.nth} here={item.here} />;
              const { message: m, index: i } = item;
              if (isMoveRow(m)) return <ReservationRow key={m.id} message={m} index={i} count={messages.length} busy={busy} queue={queue} />;
              const draft = edit.edits[m.id];
              return draft ? (
                <QueuedEditor
                  key={m.id}
                  id={m.id}
                  chatId={chatId}
                  focusOnOpen={edit.last === m.id}
                  index={i}
                  withGrip={messages.length > 1}
                  busy={busy}
                  ready={i === 0 && readyForEdit}
                  gated={isGatedMessage(m)}
                  text={draft.text}
                  attachments={draft.attachments}
                  onChange={(text) => edit.update(m.id, { text })}
                  onAttachmentsChange={(attachments) => edit.update(m.id, { attachments })}
                  onSave={(attachments) => edit.save(m.id, attachments, false)}
                  onSaveAndSend={(attachments) => edit.save(m.id, attachments, true)}
                  onCancel={() => edit.cancel(m.id)}
                />
              ) : (
                <QueuedRow key={m.id} message={m} index={i} count={messages.length} busy={busy} selected={selection.selected.includes(m.id)} stopBefore={stops.includes(i)} stopAfter={stops.includes(i + 1)} />
              );
            })}
          </div>
        )}
      </div>
    </QueueActionsContext.Provider>
  );
}
