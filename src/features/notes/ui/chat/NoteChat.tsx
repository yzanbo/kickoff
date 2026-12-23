import "./NoteChat.css";
import { MessageSquare, Minimize2, PanelBottom, PanelRight } from "lucide-react";
import { useImperativeHandle, useState, type MutableRefObject } from "react";
import type { Attachment, ChatOptions } from "@shared/chat/types";
import { isTextNoteKind, noteFileKindOf } from "@shared/notes/fileKinds";
import { notesApi } from "@/features/notes/ui/api";
import { CloseButton, IconButton } from "@/foundation/ui/kit/IconButton";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { appendDraft, appendToDraft, Composer, focusDraft, noteWaitTexts, useSendKeyHints, type ComposerDraft } from "@/features/composer/ui";
import { forgetNoteChatStartDraft, noteChatStartDraft } from "./noteChatStartDraft";
import { ChatProviderContext, useChatOptions } from "@/features/ai/ui";
import { cx } from "@/foundation/ui/lib/cx";
import { ChatScreen, useWideText } from "@/features/conversation/ui";
import { addChat, ChatRestrictionsControl, MainChatContext, RestrictionNotice, screenOfChat, useDraftRestrictionsPopover, useNoteChatOf, type ChipsPortal, type DraftRestrictionsState } from "@/features/chat/ui";
import { startNoteNewChat } from "@/features/notes/ui/noteChatStart";
import { useInToolPanel } from "@/features/projects/ui";
import { useTrustGate } from "@/features/projectTrust/ui";

/** 外からノートのチャットの欄を動かす API（本文の右クリックの「ノートのチャット」の組） */
export interface NoteChatHandle {
  /** 入力欄の文の後ろに足す（attachments は添付。まだチャットがなければ、最初の指示の入力欄に） */
  add: (text: string, attachments?: Attachment[]) => void;
}

/** 欄の置き場所（本文の右 / 下。storage.ts の chatPlace） */
export type NoteChatPlace = "right" | "bottom";

/**
 * ノートのチャットの欄（本文の右か下を見出しで選ぶ。幅で勝手に入れ替えない）: ノートごとに 1 つの、ふつうのチャット（Claude Code。モデルの選択・音声入力・返事を書きながら見せる・
 * 送信待ち・添付などはメインのチャットと同じ）。AI はノートのファイルを直接読み書きし、書き換えると開いているノートが読み直す（コアがノートの変更を知らせる）。
 * まだチャットがなければ、最初の指示の入力欄だけを出し、送るとチャットを作る。送る前に、書きかけのノートを保存する（beforeSend）。
 * 画像・PDF・Office などのファイルでは、最初の案内と入力欄の例を、中身を一緒に書く言い方でなくファイルについて頼む言い方にする
 */
export function NoteChat({
  projectId,
  path,
  visible,
  beforeSend,
  sendWait,
  handleRef,
  place,
  onPlaceChange,
  onHide,
  onQuickOnly,
  chipsPortal,
  draftRestrictions,
}: {
  projectId: number;
  path: string;
  visible: boolean;
  /** 送る前にすること（書きかけのノートを保存する。保存できなければ SendCancelled を投げて送らない） */
  beforeSend: () => Promise<void>;
  /** 送る指示を待たせる間の「〇〇が終わったら」までの文（待たせなければ null。チャットがあれば、チャットの様子から同じ文を読む） */
  sendWait: string | null;
  handleRef: MutableRefObject<NoteChatHandle | null>;
  place: NoteChatPlace;
  onPlaceChange: (place: NoteChatPlace) => void;
  /** 非表示にする（欄を閉じ、ノートの下の入力欄も出さない） */
  onHide: () => void;
  /** 欄を閉じて、ノートの下の入力欄だけを出す（チャット表示のみ） */
  onQuickOnly: () => void;
  /** 欄を閉じている間に、上のピルの列を描く先（ノートの下の入力欄の上。開いている間は null） */
  chipsPortal: ChipsPortal | null;
  draftRestrictions: DraftRestrictionsState;
}) {
  const stored = useNoteChatOf(projectId, path);
  // 作ったばかりのチャット（一覧の知らせが届くまでの間も、そのチャットを出す）
  const [created, setCreated] = useState<{ path: string; id: number } | null>(null);
  const chatId = stored?.id ?? (created?.path === path ? created.id : undefined);
  // まだチャットがないときの最初の指示の書きかけ（ノートごとに残す。ノートを替えて戻る・欄を閉じる・開き直すでも消えない）
  const startDraft = noteChatStartDraft(projectId, path);
  // 外から読む API（描く中で ref に書かない）
  useImperativeHandle(handleRef, () => ({
    add: (text, attachments) => {
      if (chatId === undefined) {
        appendDraft(startDraft, text, attachments);
        focusDraft(startDraft, { end: true });
      } else if (screenOfChat(chatId)) appendToDraft(chatId, text, attachments);
    },
  }));
  return (
    <aside className="note-chat slide-pane-inner" aria-label="ノートのチャット">
      <header className="note-chat-head bar">
        <MessageSquare size={14} aria-hidden />
        <span className="note-chat-title">ノートのチャット</span>
        <span className="spacer" />
        <Segmented<NoteChatPlace>
          look="toggle"
          label="ノートのチャットの置き場所"
          value={place}
          onChange={onPlaceChange}
          options={[
            { value: "bottom", label: "下に表示（本文の下に置く）", icon: PanelBottom, iconOnly: true },
            { value: "right", label: "右に表示（本文の右に置く）", icon: PanelRight, iconOnly: true },
          ]}
        />
        {/* チャット表示のみ（会話を畳んで、ノートの下の入力欄だけにする）・非表示にする（欄も入力欄も出さない） */}
        <IconButton icon={Minimize2} iconSize={14} label="チャット表示のみ" title="会話の欄を閉じて、ノートの下にチャットの入力欄だけを出す（続けて頼める）" onClick={onQuickOnly} />
        <CloseButton iconSize={15} label="非表示にする" title="ノートのチャットを非表示にし、ノートだけを広く見る（見出しの吹き出しのボタンで開く・▾ で戻せる）" onClick={onHide} />
      </header>
      <div className="note-chat-body">
        {chatId === undefined ? (
          <NoteChatStart
            key={path}
            projectId={projectId}
            textual={isTextNoteKind(noteFileKindOf(path))}
            draft={startDraft}
            sendWait={sendWait}
            draftRestrictions={draftRestrictions}
            onStart={async (text, attachments, options) => {
              await beforeSend();
              const chat = await notesApi("POST /api/projects/:projectId/note/chat", {
                params: { projectId },
                body: { path, text, options, attachments, ...draftRestrictions.payload },
              });
              draftRestrictions.reset();
              addChat(chat);
              // 作ったら書きかけを消す（最初の指示の入力欄はすぐ会話に替わり、送ったあとの片付けが添付まで届かないため）
              forgetNoteChatStartDraft(projectId, path);
              setCreated({ path, id: chat.id });
            }}
          />
        ) : (
          <NoteChatView key={chatId} chatId={chatId} visible={visible} beforeSend={beforeSend} chipsPortal={chipsPortal} />
        )}
      </div>
    </aside>
  );
}

/**
 * ノートのチャットの会話（ふつうのチャットの画面。右の欄は重ねない。ピルの列と送信待ちは、欄を閉じている間ノートの下の入力欄の上に出す）。
 * ツールパネルの中は、MainChatContext を null で包み直して独立のノートのチャットとして動かし、inToolPanel と新しいチャットで聞くの開き先を渡す
 * （子チャットを作ると真ん中の画面がノートのチャットへ移るため、子チャットの入口を出さずにボタンを 3 つ並べる）
 */
function NoteChatView({ chatId, visible, beforeSend, chipsPortal }: { chatId: number; visible: boolean; beforeSend: () => Promise<void>; chipsPortal: ChipsPortal | null }) {
  const inToolPanel = useInToolPanel();
  if (inToolPanel) {
    return (
      <MainChatContext.Provider value={null}>
        <ChatScreen
          chatId={chatId}
          visible={visible}
          host={{
            surface: "note",
            pausable: false,
            side: null,
            inToolPanel: true,
            openNewChat: (place, seed) => startNoteNewChat(place.projectId, seed ?? { text: "", attachments: [] }),
            beforeSend,
            chipsPortal,
            mainChatId: null,
          }}
        />
      </MainChatContext.Provider>
    );
  }
  return <ChatScreen chatId={chatId} visible={visible} host={{ surface: "note", pausable: false, side: null, beforeSend, chipsPortal, mainChatId: null }} />;
}

/** まだチャットがないときの、最初の指示の入力欄（メインの新しいチャットと同じ入力欄。送るとノートのチャットを作る）。textual = 文字のまま書くファイル（ノート・文字のファイル・CSV） */
function NoteChatStart({
  projectId,
  textual,
  draft,
  sendWait,
  draftRestrictions,
  onStart,
}: {
  projectId: number;
  textual: boolean;
  draft: ComposerDraft;
  sendWait: string | null;
  draftRestrictions: DraftRestrictionsState;
  onStart: (text: string, attachments: Attachment[], options: ChatOptions) => Promise<void>;
}) {
  const options = useChatOptions({ projectId });
  const restrictionPopover = useDraftRestrictionsPopover(draftRestrictions, options.permission);
  // プロジェクトの信頼の確かめ（ノートのチャットはプロジェクトの本体で動く）
  const trust = useTrustGate({ projectId, worktree: null, provider: options.provider });
  // 会話の横幅はチャットの画面と同じ（標準なら上限で真ん中、広げるなら幅いっぱい。ノートの下の入力欄とも同じ）
  const [wide] = useWideText();
  // 案内に添える送るキー・改行のキーは、チャット欄と同じ（キーのないものは省く）
  const hints = useSendKeyHints("送る");
  const wait = sendWait === null ? null : noteWaitTexts(sendWait);
  const ask = textual
    ? "ノートについて話す（例: 機能案を一緒に考えて / 優先度順に並べて反映して）"
    : "ファイルについて話す（例: 要約して / 大事な点を新しいノートにまとめて）";
  return (
    <div className={cx("chat-page chat-panel note-chat-start", wide && "wide")}>
      <div className="timeline">
        <div className="note-chat-hero">
          <MessageSquare size={22} aria-hidden />
          {textual ? (
            <>
              <p>このノートについて AI と話しながら、中身を一緒に作ります。AI はノートを読み、頼むと直接書き換えます（書き換えると本文もすぐ変わります）。</p>
              <p className="muted small">本文で文を選んで右クリックの「ノートのチャット」の「選択部分を追加」で、その部分を引用して入力欄に足せます。</p>
            </>
          ) : (
            <p>このファイルについて AI と話します（要約・読み取り・整理など）。AI は読める形ならファイルを読み、頼むと直します（直すと表示もすぐ変わります）。</p>
          )}
        </div>
      </div>
      <div className="chat-composer">
        {draftRestrictions.loaded ? (
          <RestrictionNotice
            draft
            sandboxEnabled={draftRestrictions.sandboxEnabled}
            editScopeEnabled={draftRestrictions.editScopeEnabled}
            onOpen={restrictionPopover.openPopover}
            noticeId={restrictionPopover.noticeId}
          />
        ) : (
          <p className="composer-notice small">制限の設定を読み込み中です。</p>
        )}
        {trust.confirm}
        {/* 欄の AI（要約・候補が読む。入れないと Claude Code として扱われる） */}
        <ChatProviderContext.Provider value={options.provider}>
          <Composer
            // 会話が始まったあとのチャット欄と同じく、定型文の列（右クリックで出す・隠す）とコンテキストのメーター（まだ 0%）
            place={{ projectId, worktree: null, chatId: null }}
            options={options}
            restrictionControl={<ChatRestrictionsControl {...restrictionPopover.controlProps} />}
            barFitKey={draftRestrictions.barFitKey}
            draft={draft}
            placeholder={wait?.placeholder ?? (hints ? `${ask}。${hints}` : ask)}
            send={{ submit: ({ text, attachments }) => onStart(text, attachments, options.options), sendOther: trust.blocked ? undefined : (text) => onStart(text, [], options.options), blocked: trust.blocked, label: wait?.sendLabel }}
          />
        </ChatProviderContext.Provider>
      </div>
    </div>
  );
}
