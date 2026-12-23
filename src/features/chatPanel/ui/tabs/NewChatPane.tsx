import { SquarePen } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type MutableRefObject } from "react";
import { taskTitle } from "@shared/chat/chatTask";
import type { Attachment, Chat } from "@shared/chat/types";
import type { ProviderId } from "@shared/settings/types";
import { ChatProviderContext, ProviderPicker, useChatOptions } from "@/features/ai/ui";
import { WorkplacePicker } from "./WorkplacePicker";
import { isGoneWorktree, newWorktreeBaseNote, workplacePath, type WorkplaceChoice } from "@/foundation/ui/workplace/workplace";
import { checkBusyWorkplace, useChats, chatsApi, BusyNeighborsNotice, ChatRestrictionsControl, RestrictionNotice, useBusyNeighbors, useDraftRestrictions, useDraftRestrictionsPopover } from "@/features/chat/ui";
import { appendDraft, claimVoiceHandoff, Composer, composerPills, focusDraft, newChatComposerDraft, patchNewChatDraft, useNewChatDraft, useSendKeyHints, type NewChatDraft, type VoiceReply, SendCancelled } from "@/features/composer/ui";
import { useWorktrees, worktreesStore } from "@/foundation/ui/workplace/worktreesStore";
import { useChatHeaderItems, useChatHeaderRowHidden, DraftChatPage } from "@/features/conversation/ui";
import { AgentSplit } from "@/features/chatPanel/ui/agents/AgentSplit";
import { draftScope } from "@/features/panel/ui";
import type { SidePanelHandle } from "@/features/chat/ui";
import { useProjects, useIsCommonProject, ProjectPicker } from "@/features/projects/ui";
import { groupNameIn, useGroups, GroupPicker } from "@/features/groups/ui";
import { useTrustGate } from "@/features/projectTrust/ui";
import { wasFieldRestored } from "@/foundation/ui/hooks/useFieldMemory";
import { withKey } from "@/foundation/ui/commands";

/** 送る前の新しいチャットには、読み上げる返答がまだない */
const NO_REPLIES: VoiceReply[] = [];

interface Props {
  /** 下書きのキー（このタブのキー。右の欄の範囲 draft-<key>。送ったら、できたチャットの右の欄へ中身を移す） */
  draftKey: string;
  /** いま見えているか（見えていないタブに文を戻すときは、入力欄にピントを移さない） */
  visible?: boolean;
  /** 最初のメッセージを送ってチャットができたとき（このタブをそのチャットに置き換える） */
  onCreated: (chat: Chat) => void;
  /** 作成先を選び直したとき（書きかけの文と添付を持って、選んだ先のチャットのパネルで開き直す。グループ・作業場所はその先の初めの値から） */
  onProjectChange: (projectId: number) => void;
}

/**
 * 右側のパネルで始める新しいチャット（最初のメッセージを送ると、そのチャットのタブになる）。中身（書きかけの文・添付・名前・作成先）は composer の下書きの店。
 * チャットの画面と同じく右の欄を持ち（AgentSplit。範囲は下書きのタブの draft-<key>）、ノートのピルから開いたノートはここに開く。送ったら中身はできたチャットの右の欄へ移る
 */
export function NewChatPane({ draftKey, visible = true, onCreated, onProjectChange }: Props) {
  const saved = useNewChatDraft(draftKey);
  if (!saved) return null;
  return <NewChatForm draft={saved} visible={visible} onCreated={onCreated} onProjectChange={onProjectChange} />;
}

function NewChatForm({ draft: saved, visible, onCreated, onProjectChange }: Omit<Props, "draftKey" | "visible"> & { draft: NewChatDraft; visible: boolean }) {
  const { key: draftKey, projectId, group, title, worktree, newWorktree, seed, task } = saved;
  const { projectsById, loaded: projectsLoaded } = useProjects();
  // 右の欄の操作（流れの中のカードへ移ることがないので、受け取るだけ）
  const side: MutableRefObject<SidePanelHandle | null> = useRef(null);
  const project = projectsById.get(projectId);
  // 共通は作業中のチャットがあっても聞かずに送る（共通のチャットはみな同じ作業フォルダ）。作業場所のチップは、共通のワークツリーの一覧をコアが空で返すので出ない
  const common = useIsCommonProject(projectId);
  // 使う AI（初めはプロジェクトの AI。チャット欄のチップで選び直せ、送ったあとは変えない）
  const [pickedProvider, setPickedProvider] = useState<ProviderId | null>(null);
  const provider: ProviderId = pickedProvider ?? project?.provider ?? "claude";
  const options = useChatOptions({ projectId, provider });
  const chats = useChats({ projectId });
  // 作業場所（初めは本体か、作業場所別のまとまりから始めたときはそのワークツリー。並行して進めたいときにワークツリーを選ぶ）
  // 新しいワークツリーを選んだ・「AI に渡す」で選んで始めたときは、下書きに残した名前と元で、送ったときに作る
  const initialPlace = (): WorkplaceChoice => (worktree ? { kind: "existing", path: worktree } : newWorktree ? { kind: "new", ...newWorktree } : { kind: "main" });
  const [place, setPlace] = useState<WorkplaceChoice>(initialPlace);
  // 作業場所を選び直したら、下書きとタブのまとまり（作業場所別）も合わせる。2 つの項目は必ず一緒に書く（片方だけ残ると、開き直したときに別の場所になる）
  const changePlace = (next: WorkplaceChoice) => {
    setPlace(next);
    patchNewChatDraft(draftKey, {
      worktree: next.kind === "existing" ? next.path : undefined,
      newWorktree: next.kind === "new" ? { branch: next.branch, base: next.base } : undefined,
    });
  };
  // 初めの作業場所がもうないワークツリー（作業場所が消えたチャットの右クリックから始めた・下書きを残しているうちに消えた）なら本体に直す
  // （チップは本体に見えるのに、送るとコアが断るため。下書きの作業場所も直す）
  const worktrees = useWorktrees(projectId);
  const gone = place.kind === "existing" && isGoneWorktree(worktrees, place.path);
  const resetGonePlace = useEffectEvent(() => changePlace({ kind: "main" }));
  useEffect(() => {
    if (gone) resetGonePlace();
  }, [gone]);
  // 同じ作業場所で作業中のほかのチャットの数（同じファイルを触るとぶつかる。チャットの画面と同じ数え方・同じ知らせ）
  const busyNeighbors = useBusyNeighbors(projectId, workplacePath(place));
  // プロジェクトの信頼の確かめ（信頼するか決めるまで送れない。新しいワークツリーはまだないので本体の設定で聞く）
  const trust = useTrustGate({ projectId, worktree: place.kind === "existing" ? place.path : null, provider });
  // 作成先のグループ（作る・名前を変える・消すと、サーバーの知らせで選択肢も直る）
  const groups = useGroups(projectId);
  const groupName = groupNameIn(groups, group);
  // 作成先のグループを変える（グループ名はタブの表示に使う）
  const changeGroup = (next: number | undefined, name: string | undefined) => patchNewChatDraft(draftKey, { group: next, groupName: name });
  // グループ名が分かったら、タブにも出す
  const tellGroupName = useEffectEvent((name: string) => changeGroup(group, name));
  useEffect(() => {
    if (groupName) tellGroupName(groupName);
  }, [groupName]);

  // 見出しに出す項目（チャットの見出しと同じ設定）
  const shows = useChatHeaderItems();
  const rowHidden = useChatHeaderRowHidden();
  // 入力欄の案内のキーは、チャット欄と同じ送るキー・改行のキー（キーのないものは案内から省く）
  const hints = useSendKeyHints();

  const ready = projectsLoaded && (chats.loaded || chats.error !== undefined);
  const restrictions = useDraftRestrictions({ common, provider });
  // ready になる前は Composer 自体が描かれていないため、警告クリックでポップオーバーを開かない
  const restrictionPopover = useDraftRestrictionsPopover(restrictions, options.permission, ready);
  // 入力欄の下書きは下書きの店（書くたびにすぐ残す。送る前の添付も）
  const draft = newChatComposerDraft(draftKey);
  // 書きかけていた文（送信待ちの指示から始めたときの文も）があれば、入力欄ができたら 1 回だけピントを末尾へ。隠れているタブ（閉じたパネル・ほかのタブの裏）では移さない
  const focused = useRef(false);
  const focusOnce = useEffectEvent(() => {
    if (!ready || focused.current) return;
    focused.current = true;
    // 離れる前のピントとキャレットを入力欄が戻したときは、そちらを優先する（文の終わりへ動かさない）
    if (visible && (saved.text || seed) && !wasFieldRestored(draft.id)) focusDraft(draft, { end: true });
  });
  useEffect(() => {
    focusOnce();
  }, [ready]);

  // 最初の指示を送ってチャットを作る（チャット欄の送信と、定型文の列の ⌘クリック・「すぐ送る」で共通）
  const start = async (prompt: string, attachments: Attachment[]) => {
    // 作業中のチャットがある作業場所に送るときは、送る前に選んでもらう（質問だけなら、このままでよい。既定を決めていればそのとおりに）
    let target = place;
    const path = workplacePath(place);
    if (!common && path !== undefined) {
      const choice = await checkBusyWorkplace(projectId, path, { onExisting: "checkout" });
      if (!choice) throw new SendCancelled();
      if (choice !== "here") {
        target = { kind: "new", ...choice };
        changePlace(target);
      }
    }
    const chat = await chatsApi.startChat(projectId, {
      text: prompt,
      title,
      provider,
      options: options.options,
      attachments,
      group_id: group,
      github: seed?.github,
      task_number: task?.number,
      ...restrictions.payload,
      ...(target.kind === "existing" ? { worktree_path: target.path } : target.kind === "new" ? { new_worktree_branch: target.branch, new_worktree_base: target.base } : {}),
    });
    // 新しいワークツリーを作ったときは、ブランチの一覧をすぐ取り直す
    if (target.kind === "new") worktreesStore.invalidate(projectId);
    // 音声モードの間に送ったなら、できたチャットのチャット欄で音声モードを続ける（このタブはそのチャットに置き換わる）
    claimVoiceHandoff(chat.id);
    onCreated(chat);
  };

  const placeBase = place.kind === "new" ? newWorktreeBaseNote(place.base) : null;
  const groupBadge = groups.length > 0 && shows("group");
  return (
    <AgentSplit scope={draftScope(draftKey)} handleRef={side}>
    <DraftChatPage
      provider={provider}
      restrictionNotice={
        restrictions.loaded ? (
          <RestrictionNotice
            draft
            sandboxEnabled={restrictions.sandboxEnabled}
            editScopeEnabled={restrictions.editScopeEnabled}
            onOpen={restrictionPopover.openPopover}
            noticeId={restrictionPopover.noticeId}
          />
        ) : (
          <p className="composer-notice small">制限の設定を読み込み中です。</p>
        )
      }
      badges={
        <>
          {/* チャットの見出しと同じバッジ・同じ順（プロジェクト → グループ → 作業場所）。どれも押すと選び直せる（作成先は共通と各プロジェクト）。
              作成先のチップは送る前に作成先を選び直す手段なので、見出しの「プロジェクト」を隠していても出す（見出しの項目は初めプロジェクトを隠している） */}
          {project && <ProjectPicker value={project.id} onPick={onProjectChange} />}
          {groupBadge && <GroupPicker groups={groups} value={group} onChange={(next) => changeGroup(next, groupNameIn(groups, next))} />}
          {shows("worktree") && <WorkplacePicker projectId={projectId} value={place} onChange={changePlace} />}
        </>
      }
      hero={
        <div className="new-chat-hero">
          <div className="new-chat-icon">
            <SquarePen size={22} />
          </div>
          <h1>{project?.name ?? ""}</h1>
          <p className="muted">調べもの・設計・実装・テストなど、AI に頼みたいことを書いて始めます</p>
          {task && <p className="muted small">タスク {taskTitle(task)} につながっています（送ると、このタスクのチャットになります）</p>}
          {groupName && <p className="muted small">グループ「{groupName}」に追加されます</p>}
          {seed && <p className="muted small">聞くことを入力欄に入れました。直して送れます{groupBadge && !rowHidden ? "（作成先のグループは上で選べます）" : ""}</p>}
          {seed?.github && <p className="muted small">作るチャットは GitHub の #{seed.github.number} と結び付きます</p>}
          {place.kind === "new" && <p className="muted small">新しいワークツリー「{place.branch}」を作り、その中で作業します{placeBase && `（${placeBase}）`}</p>}
        </div>
      }
    >
      {/* 会話が始まったあとのチャット欄と同じく、ピルの列の上に作業中のほかのチャットの知らせ */}
      {!common && <BusyNeighborsNotice count={busyNeighbors} />}
      {/* 会話が始まったあとのチャット欄と同じピルの列（ノートと MCP。指示の履歴・ToDo・サブエージェント・子チャットは中身がないので出さない） */}
      <div className="composer-chips">
        {composerPills().map((Pill, i) => (
          <Pill key={i} projectId={projectId} worktree={place.kind === "existing" ? place.path : null} provider={provider} chatId={null} attach={(a) => (appendDraft(draft, "", [a]), focusDraft(draft))} />
        ))}
      </div>
      {trust.confirm}
      {ready && (
        <ChatProviderContext.Provider value={provider}>
        <Composer
          // 新しいワークツリーはまだないので、本体から探す
          place={{ projectId, worktree: place.kind === "existing" ? place.path : null, chatId: null }}
          options={options}
          // 使う AI（チャット欄のモデルの左。押すと選び直す）
          providerChip={<ProviderPicker value={provider} onChange={setPickedProvider} />}
          restrictionControl={<ChatRestrictionsControl {...restrictionPopover.controlProps} />}
          barFitKey={restrictions.barFitKey}
          autoFocus
          draft={draft}
          placeholder={withKey("例: ログイン画面を作って", hints)}
          // 定型文の列・右クリックの定型文の列の表示・右下のコンテキストのメーター（まだ 0%）は、チャットの画面のチャット欄と同じ差し込み
          send={{ submit: ({ text, attachments }) => start(text, attachments), sendOther: trust.blocked ? undefined : (text) => start(text, []), blocked: trust.blocked }}
          // 音声モード（話して最初の指示を送ると、チャットを作り、できたチャットで音声モードを続ける。送る前に確かめてやめたら何もしない）
          voiceMode={{
            replies: NO_REPLIES,
            draft: true,
            send: (text) =>
              start(text, []).catch((e: unknown) => {
                if (!(e instanceof SendCancelled)) throw e;
              }),
          }}
        />
        </ChatProviderContext.Provider>
      )}
    </DraftChatPage>
    </AgentSplit>
  );
}
