import "./Composer.css";
import { useContext, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { markInteractive } from "@/foundation/ui/lib/bootMarks";
import { cx } from "@/foundation/ui/lib/cx";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { ChatOptionsBar, ChatProviderContext, type ChatOptionsState } from "@/features/ai/ui";
import { AttachButton } from "./AttachButton";
import { PendingFileChips } from "./PendingFileChips";
import type { VoiceReply } from "./selectors";
import { composerParts, useVoiceMode, type ComposerPlace, type ComposerVoiceModeInput } from "./composerSlots";
import type { ComposerSend } from "./composerModel";
import { SuggestList } from "./suggest/SuggestList";
import { useSuggest } from "./suggest/useSuggest";
import { useDraftFiles } from "./useDraftFiles";
import { memoryDraft, useDraftText, type ComposerDraft } from "./composerDraft";
import { ComposerInsertProvider, useComposerField } from "./composerFields";
import { usePromptHistory } from "./usePromptHistory";
import { sendModeOf, useComposerKeys, type SendWhen } from "./composerKeys";
import { composerKeys } from "./keys";
import { MessageField, useMessageField } from "./MessageField";
import type { FieldKeys, SubmitHow } from "./messageFieldModel";
import { ComposerActions } from "./ComposerActions";
import { QueueModeToggle, useQueueMode } from "./QueueModeToggle";
import { useComposerSend } from "./useComposerSend";
import { ChatContextButton } from "./ChatContextButton";
import { useComposerTextMenu } from "./useComposerTextMenu";
import { useComposerBarFit } from "./useComposerBarFit";
import { spliceText } from "@shared/composer/spliceText";
import { useComposerSummary } from "./summary/useComposerSummary";

interface Props {
  /** どこの入力欄か（候補の作業場所・「ほかのチャットを参照」で除くチャット・差し込み） */
  place: ComposerPlace;
  /** 書きかけの文と送る前の添付の残し先（既存のチャットは chatComposerDraft。渡さなければ入力欄を作り直すと消える） */
  draft?: ComposerDraft;
  /** 送る関数と作業中の様子 */
  send: ComposerSend;
  /** モデル・推論の深さ・権限モードの選択（なければ出さない。サブエージェントのタブなど） */
  options?: ChatOptionsState;
  /** 発言を呼び出すキー（既定 ↑↓）で呼び出す、このチャットで前に送った自分の発言（新しい順。新しいチャットの入力欄では渡さない） */
  history?: string[];
  /** 音声モード（波形のボタン）を出すとき: 読み上げる候補の返答と、起こした文を送る関数。既存のチャットは chatId、送る前の新しいチャットは draft */
  voiceMode?: Pick<ComposerVoiceModeInput, "replies" | "send" | "chatId" | "draft">;
  /** 枠の中のいちばん上に置く、枠の上の差し込みの行（預かった指示の書き直しの行・子チャットからの依頼のチップ）。定型文の列はその下に差し込む */
  header?: ReactNode;
  /** 使う AI のチップ（下の行のモデルの左に置く） */
  providerChip?: ReactNode;
  /** チャットの制限ボタン（下の行のオプションの右に置く） */
  restrictionControl?: ReactNode;
  /** 下の行の幅フィットを再計測する追加キー（制限ラベルの変化など） */
  barFitKey?: string;
  placeholder: string;
  autoFocus?: boolean;
  /** 文を書く欄のキー（省けばチャット欄の送る・いま・あとで。預かった指示の書き直しは、書き直しを保存するキー） */
  fieldKeys?: FieldKeys;
}

const NO_REPLIES: VoiceReply[] = [];

/** チャット欄のキー（送る・作業中の「いま」・「あとで」） */
const CHAT_FIELD_KEYS: FieldKeys = { submit: composerKeys.send, now: composerKeys.sendNow, later: composerKeys.sendLater };

/** 停止中に中断のキーを押したとき（もう止めているので何もしない） */
const ignoreStop = () => {};

/**
 * チャットの入力欄（送るキー（既定 Enter）で送信・⇧Enter で改行。📎・ドラッグ＆ドロップ・貼り付けでファイルを添付。音声入力と音声モードは差し込み）。
 * 文を書く欄は MessageField、送る処理は useComposerSend、右下の操作（中断・送信・送り方の切り替え）は ComposerActions。
 * 定型文の列・右クリックの項目・右下のメーターは差し込み（composerSlots）で、place.slots で出さないものを選ぶ
 */
export function Composer({ place, draft, send, options, history, voiceMode, header, providerChip, restrictionControl, barFitKey, placeholder, autoFocus, fieldKeys = CHAT_FIELD_KEYS }: Props) {
  const parts = composerParts();
  const shows = { topRow: place.slots?.topRow !== false, meter: place.slots?.meter !== false, menu: place.slots?.menu !== false };
  // 新しいチャットも含め、入力欄は空から始める（あらかじめ文を入れない）。既存のチャットだけは、自分が書きかけていた文を戻す
  const [ownDraft] = useState(() => memoryDraft());
  const store = draft ?? ownDraft;
  const [text, setText] = useDraftText(store);
  // 入力欄が置かれた（起動の時刻の記録）
  useLayoutEffect(() => markInteractive("composer"), []);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // 入力欄の文の要約（下の行のボタン・入力欄の上の案の欄・右クリック・⌥⌘S。summary/）
  const summary = useComposerSummary({ draft: store, textareaRef, rootRef, provider: useContext(ChatProviderContext), text, setText });
  // 外からピントを移せるよう、描いている間だけ下書きの残す先ごとの登録簿に載せる（focusComposer・focusDraft）
  useComposerField(store.id, textareaRef);
  const attach = useDraftFiles(store);
  /** 文をキャレットの位置に入れる（選んでいればその範囲と置き換える。入れた後ろにキャレットを置く。定型文の列から） */
  const insert = (value: string) => {
    const el = textareaRef.current;
    const current = el?.value ?? text;
    const next = spliceText(current, { start: el?.selectionStart ?? current.length, end: el?.selectionEnd ?? current.length }, value);
    setText(next.text);
    requestAnimationFrame(() => {
      const target = textareaRef.current;
      target?.focus();
      target?.setSelectionRange(next.caret, next.caret);
    });
  };
  // 文を書く欄の右クリック（切り取り・コピー・貼り付けと、差し込みの項目）
  const menuItems = shows.menu && parts.menus.length > 0 ? parts.menus.map((Items, i) => <Items key={i} place={place} />) : undefined;
  const textMenu = useComposerTextMenu({ textareaRef, setText, items: menuItems, rangeItems: summary.menuItems });
  // コンパクト表示（文字・余白・下の道具を小さくする。設定の「表示」で切り替え、どのチャット欄にもすぐ効く）
  const [compact] = useSetting(storage.settings.compact);
  // 前に送った発言を呼び出す（composer.recallOlder・recallNewer）
  const promptHistory = usePromptHistory({ prompts: history, text, setText, textareaRef });
  // / と @ の候補（作業場所から探す）。呼び出した発言を出している間は出さない
  const suggest = useSuggest({ target: place.worktree ? { projectId: place.projectId, worktree: place.worktree } : place.projectId, text, setText, textareaRef, paused: promptHistory.recalled });
  // 文を書く欄（fieldKeys で送る。候補を出している間は候補のキーを候補に、空の欄・呼び出した発言では発言を呼び出すキーを前の発言に使う）。
  // 音声入力（マイク・録音の開始・停止のキー）も欄が持つ。録音中の送るキー・送信ボタンは、起こした文を入れてそのまま送る
  const field = useMessageField({
    value: text,
    onChange: setText,
    onSubmit: (how) => submit(how),
    onKeyDown: (e) => suggest.handleKey(e) || promptHistory.handleKey(e),
    keys: fieldKeys,
    textareaRef,
    keepHeldOnBlur: true,
    // 離れる前に書いていたら、戻ったときにピントとキャレットを戻す（同じ下書きの欄は同じ鍵）
    memoryKey: store.id,
  });
  // 書いた分だけ高さを伸ばすのは CSS（Composer.css の field-sizing: content と max-height）に任せる（打つたびに測らない）
  const sender = useComposerSend({
    text,
    files: attach,
    send,
    recording: field.voice.recording,
    onSent: () => {
      setText("");
      attach.clear();
      summary.forget();
      // 音声モードの間に入力欄から送ったら、止めていた読み上げを戻して、その返答を読む
      voice.noteSent();
    },
  });
  // 作業中の送り方（いま / あとで。どのチャットでも同じ）。作業中・止めている送信待ちがあるときに出す
  const [queueMode, setQueueMode] = useQueueMode();
  const queueToggle = <QueueModeToggle busy={Boolean(send.busy)} value={queueMode} onChange={setQueueMode} />;
  // 音声モード: 話し終わったら、すぐ送る（その間は文を書く欄を隠して音声モードの欄を出す）か、入力欄に入れる。返答は読み上げる（composerSlots の voice）
  const voice = useVoiceMode(field.bridge, {
    replies: voiceMode?.replies ?? NO_REPLIES,
    busy: Boolean(send.busy),
    send: (spoken) => voiceMode?.send(spoken) ?? Promise.resolve(),
    draft: voiceMode?.draft,
    chatId: voiceMode?.chatId,
    // すぐ送るときの作業中の送り方は既存のチャットだけ
    queueToggle: voiceMode && !voiceMode.draft ? queueToggle : undefined,
  });

  /** 送信ボタン・送るキー（「いま」のキー = いま・「あとで」のキー = あとで。録音中なら、文を書く欄が止めて起こした文を入れてから呼ぶ） */
  const submit = (how: SubmitHow) => {
    // 新しいチャットで音声モードの間に送るなら、できたチャットへ音声モードを引き継ぐ
    if (voice.active) voice.beforeSend();
    void sender.send(sendModeOf(how));
  };

  // 「いま」「あとで」のキーの修飾キー（既定 ⌘ / ⌘⇧）を押している間だけ、その送り方のボタンを光らせる（選んでいる送り方そのものは変えない。キーを離した・ピントが枠の外へ出たら消す）
  const held = field.held;
  const heldMode: SendWhen | undefined = field.heldHow;
  // 停止中の中断のキーは何もしない（パネルを閉じるキーにも渡さない）
  const keys = useComposerKeys({ busy: send.busy, onStop: send.stopping ? ignoreStop : send.stop, options });
  // 下の行を 1 行に収める段階（入らなくなったらアイコンだけにする。中身の幅が変わるものが変わったら測り直す）
  const { ref: barRef, className: barClass } = useComposerBarFit(
    [send.busy, send.stopping, keys.stopArmed, sender.queueing, send.holdsQueue, send.compacting, compact, send.blocked ?? send.label, options?.model, options?.effort, options?.permission, options?.fastMode, options?.ultracodeOn, barFitKey, summary.barKey].join("|"),
  );

  /**
   * 枠の中のキー: 音声モードのやめるキー・ボタンにピントがあるときの音声のキー（どちらも音声の機能が判定する）。
   * ほかは中断のキーを 2 回で中断・権限モードの切り替え（composerKeys.ts の useComposerKeys）
   */
  function onComposerKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    held.track(e);
    if (summary.onKeyDown(e) || voice.onKeyDown(e)) return;
    // 文を書く欄が先に扱った音声のキーは見ない
    if (e.defaultPrevented || !field.voice.onKeyDown(e)) keys.onKeyDown(e);
  }

  const Meter = shows.meter ? parts.meter : null;
  return (
    <div
      ref={rootRef}
      className={cx("composer", attach.dragging && "dragging", compact && "compact")}
      onKeyDown={onComposerKeyDown}
      onKeyUp={held.track}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && held.clear()}
      {...attach.dropProps}
    >
      <ComposerInsertProvider value={insert}>
        {header}
        {shows.topRow && parts.topRows.map((TopRow, i) => <TopRow key={i} place={place} send={send.sendOther} />)}
      </ComposerInsertProvider>
      {attach.files.length > 0 && (
        <div className="composer-attachments">
          <PendingFileChips files={attach.files} onRemove={attach.removeFile} />
        </div>
      )}
      <SuggestList suggest={suggest} />
      {summary.proposal}
      {voice.panel}
      <MessageField
        field={field}
        className="composer-field"
        hidden={voice.sends}
        rows={1}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onCaret={suggest.onCaret}
        onPaste={attach.onPaste}
        onContextMenu={textMenu.onContextMenu}
      />
      {textMenu.element}
      <div ref={barRef} className={cx("composer-bar", barClass)} onContextMenu={textMenu.onBarContextMenu}>
        <div className="composer-tools">
          <AttachButton size="lg" iconSize={16} className="attach-button" onFiles={attach.addFiles} />
          <ChatContextButton projectId={place.projectId} exclude={place.chatId ?? undefined} onPick={attach.addChat} />
          {summary.button}
          {providerChip}
          {options && <ChatOptionsBar state={options} />}
          {restrictionControl}
        </div>
        <ComposerActions
          busy={send.busy}
          stopping={send.stopping}
          stopArmed={keys.stopArmed}
          onStop={send.stop}
          queueing={sender.queueing}
          heldMode={heldMode}
          busyControls={voice.sends ? undefined : queueToggle}
          trailing={Meter && <Meter place={place} options={options} />}
          voice={
            <>
              {!voice.active && field.voice.button}
              {voiceMode && voice.button}
            </>
          }
          canSend={sender.canSend}
          recording={field.voice.recording}
          hasContent={sender.hasContent}
          sendLabel={send.blocked ?? send.label}
          sendCommand={fieldKeys.submit}
          onSubmit={() => field.submit("plain")}
          plain={send.compacting}
          // 録音中は、文字起こしが済むまでほかの送り先には送らない（viaReady）
          sendMenu={
            send.sendMenu && {
              label: send.sendMenu.label,
              icon: send.sendMenu.icon,
              title: send.sendMenu.title,
              items: send.sendMenu.targets.map((to) => ({ label: to.label, icon: to.icon, group: to.group, title: to.title, disabled: !sender.viaReady, onSelect: () => void sender.sendVia(to) })),
            }
          }
        />
      </div>
      {attach.dragging && <div className="drop-hint">ここにドロップして添付</div>}
      {field.voice.error}
      <ErrorText message={sender.error ?? summary.error ?? undefined} className="composer-error" />
    </div>
  );
}
