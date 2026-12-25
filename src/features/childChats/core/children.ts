// 子チャット: チャットの寄り道の質問を、親に紐づいた別のチャットで聞く（親の作業を止めずに並行して動く。何往復でも会話でき、
// 結果は自分で選んで親に渡す）。親の会話を引き継ぐなら、親のいまの作業より前に終わったところまでを写して始める（写せなければ記録で引き継ぐ）。
// 聞くことがなければ（文も添付もない）、会話を引き継いだ子チャットを作るだけで動かさない（開いてから書いて送る）
import { chatName, type Attachment, type Chat, type ChatOptionsPatch, type WorkChain } from "@shared/chat/types";
import { chatRestrictions } from "@shared/chat/restrictionNotice";
import type { ChatEventDataOf } from "@shared/chat/chatEvent";
import { isCommonProject } from "@shared/projects/kinds";
import type { ProviderId } from "@shared/settings/types";
import { resolveChatOptions } from "@shared/ai/chatOptions";
import type { AiChatRelation } from "@shared/chat/aiCreateChat";
import { assertAutoCompactTokens, assertCreateRestrictions, continuationAt, copyExactly, copyPlanOf, prepareTranscriptHandoff, settledEnd, transcriptHandoffData, workdirOf, type ChatStoreDeps, type SessionCopyStores, type TranscriptFiles } from "@/features/chat/core/index";
import { asInvalid, Invalid, NotFound } from "@/foundation/core/errors";
import type { Caller } from "@/foundation/core/http/caller";
import type { ChatRunPort } from "@/features/chat/core/index";
import { CHILD_FORK_KEEP, SessionMissingError, type AgentProvider } from "@/features/ai/core";

export interface ChildChatDeps {
  store: Pick<ChatStoreDeps, "chats" | "events" | "settings" | "projects" | "groups" | "aiDefaults" | SessionCopyStores>;
  runner: ChatRunPort;
  providers: Record<ProviderId, AgentProvider>;
  files: TranscriptFiles;
}

export interface ChildChatInput {
  /** 聞くこと */
  text: string;
  /** 親の会話から選んだ文（引用として質問の前に置く） */
  quote: string | null;
  /** 親の会話を引き継ぐか */
  inherit: boolean;
  /** 親の会話のどの記録から聞いたか（null なら、作る時点の親のいちばん新しい記録） */
  eventId: number | null;
  options?: ChatOptionsPatch;
  /** 添付（チャット欄から子チャットに送ったとき） */
  attachments?: Attachment[];
  /** 名前（AI が作るときに付けたもの。なければ文から付ける） */
  title?: string;
  /**
   * 置き場所（AI の create_chat が兄弟・親のないチャット・新しいワークツリーに作るとき。省けば会話を写す元のチャットの子で、作業場所も同じ）。
   * parentChatId が null なら親のないチャット（groupId のグループへ）
   */
  placement?: { relation: AiChatRelation; parentChatId: number | null; groupId: number | null; worktreePath: string | null; projectId?: number };
  /** AI が作った世代（AI の create_chat が作るときだけ。省けば 0） */
  aiGeneration?: number;
  /** AI が create_chat で子チャットを作るときの、作ったほうの一続きの作業（chats に記録し、止まった作業を取り消すかを上の機能が決めるのに使う） */
  creatorChain?: WorkChain | null;
  /** 動かす AI（省けば会話を写す元のチャットの AI。違う AI なら会話は引き継げない） */
  provider?: ProviderId;
  /** この子チャットのコマンドのサンドボックス（省けばアプリの既定） */
  sandboxEnabled?: boolean;
  /** この子チャットの編集先の制限（省けばアプリの既定） */
  editScopeEnabled?: boolean;
}

/** 選んだ文を Markdown の引用にする */
function quoteBlock(quote: string): string {
  return quote
    .trim()
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
}

/**
 * 名前を付けるもとの文: 頭の引用（`> ` の行）と空行を除いた残り（画面は選んだ文を引用として文に入れて送るので、名前が引用にならないように）。
 * 引用しかなければ文のまま
 */
function titleSourceOf(text: string): string {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => !/^\s*(>.*)?$/.test(line));
  return start < 0 ? text : lines.slice(start).join("\n");
}

/**
 * 子チャットを作って動かす（作業場所は親と同じ。グループには入れない）。親の会話を引き継ぐときは、親のいまの作業より前に終わったところまでを
 * 写す（親が作業中でも、1 つ前の終わった時点から始められる）。写せない時点・AI（区切りより前・丸ごとしか写せず親が作業中など。決め方は chat の continuationAt）は
 * 記録で引き継ぐ。引き継げる会話がまだないときは、選んだ文と質問だけで始め、そのことをお知らせに残す
 */
export function startChildChat(deps: ChildChatDeps, parent: Chat, input: ChildChatInput, caller?: Caller): Promise<Chat> {
  if (!input.placement) deps.runner.requirePlaced(parent.id);
  // 親の会話を写す・記録を用意する間に、子が使う作業場所を片付けられないように
  return deps.runner.enterWorkplace(input.placement ? input.placement.worktreePath : parent.worktree_path, () => inheritAndStart(deps, parent, input, caller));
}

async function inheritAndStart(deps: ChildChatDeps, parent: Chat, input: ChildChatInput, caller?: Caller): Promise<Chat> {
  const { store, runner, providers } = deps;
  const project = store.projects.get(parent.project_id);
  const targetProjectId = input.placement?.projectId ?? parent.project_id;
  const targetProject = targetProjectId === parent.project_id ? project : store.projects.get(targetProjectId);
  if (!targetProject) throw new NotFound("プロジェクトが見つかりません");
  const parentName = chatName(parent, "ai");
  // 子でないところ（兄弟・親のないチャット）に作るときは、親ではなく「作ったチャット」として書く（どこから来たか分かるように）
  const asChild = !input.placement || input.placement.relation === "child";
  // 動かす AI（既定は親と同じ）。違う AI には会話を写せない（会話の記録は AI ごと）ので、引き継がずに依頼の文で始める
  const providerId = input.provider ?? parent.provider;
  // 制限指定の検証は会話の写しや記録の引き継ぎより前に済ませる
  assertCreateRestrictions(caller, targetProject, providerId, input);
  assertAutoCompactTokens(providerId, input.options?.auto_compact_tokens);
  const otherAi = providerId !== parent.provider;
  // 親の会話を写す手順（写すのは親の記録の大きさに比例して時間がかかる。会話が長いと数十秒）か、記録で引き継ぐ文
  let fork: (() => Promise<string>) | undefined;
  let transcript: ChatEventDataOf<"transcript_handoff"> | undefined;
  // 写して始める印（このチャットの記録にない親の会話を、あとで記録で引き継ぐときにさかのぼるため。chat の transcriptSegments）
  let copied: ChatEventDataOf<"conversation_copied"> | undefined;
  let notice = asChild
    ? input.inherit
      ? `親のチャット「${parentName}」の会話を引き継いで始めました`
      : `親のチャット「${parentName}」から、会話を引き継がずに始めました`
    : `チャット「${parentName}」から作りました（${input.inherit ? "会話を引き継いでいます" : "会話は引き継いでいません"}）`;
  if (input.inherit && otherAi) {
    notice = asChild
      ? `親のチャット「${parentName}」とは AI が違うので、会話を引き継がずに始めました`
      : `チャット「${parentName}」から作りました（AI が違うので、会話は引き継がず依頼の文だけで始めました）`;
  } else if (input.inherit && project) {
    const events = store.events.list(parent.id);
    const provider = providers[parent.provider];
    const workdir = workdirOf(parent, project);
    // 丸ごと写した会話は元の作業フォルダのまま動く AI があるので、作業場所が親と違う子には丸ごとは写さない
    const samePlace = (input.placement?.projectId ?? parent.project_id) === parent.project_id && (input.placement ? input.placement.worktreePath : parent.worktree_path) === parent.worktree_path;
    // 写すのは親の作業場所なので、そこでの信頼の門を通るときだけ写す（写すのに AI の CLI を動かす AI。通らなければ記録で引き継ぐ）
    const { can, stoppedMcps } = copyPlanOf(provider, runner.trustOf(parent));
    const continuation = continuationAt(events, { end: settledEnd(events), can: { fork: can.fork, copy: can.copy && samePlace }, session: parent.session_id });
    if (continuation.kind === "fork" || continuation.kind === "copy") {
      // 子チャットは最新の区切り（最後の圧縮の要約とそのあと）だけを写す
      fork = () => copyExactly({ provider, store, projectId: parent.project_id }, continuation, workdir, { keep: CHILD_FORK_KEEP, stoppedMcps });
      copied = { from_chat_id: parent.id, through: continuation.through };
    } else if (continuation.kind === "transcript") {
      const prepared = await prepareTranscriptHandoff({ files: deps.files, events: store.events }, parent.id, events, { through: continuation.through });
      transcript = transcriptHandoffData(prepared, { fromChatId: parent.id });
    } else {
      notice = asChild
        ? `親のチャット「${parentName}」には引き継げる会話がまだないので、選択部分だけで始めました`
        : `チャット「${parentName}」から作りました（引き継げる会話がまだないので、依頼の文だけで始めました）`;
    }
  }
  // 親の会話を実際に引き継ぐとき、親と子の実効制限が異なるか親に未通知の制限変更が残っていれば、最初のお知らせに制限変化の目印を付ける（AI に新しい制限を知らせる）
  const defaults = store.settings.get();
  const parentRestrictions = chatRestrictions(parent, Boolean(project && isCommonProject(project)));
  const childRestrictions = chatRestrictions(
    { sandbox_enabled: input.sandboxEnabled ?? defaults.sandbox_enabled_by_default, edit_scope_enabled: input.editScopeEnabled ?? defaults.edit_scope_enabled_by_default },
    isCommonProject(targetProject),
  );
  const noticeRestrictionsChanged: true | undefined =
    Boolean(fork || transcript) &&
    (parentRestrictions.sandboxEnabled !== childRestrictions.sandboxEnabled ||
      parentRestrictions.editScopeEnabled !== childRestrictions.editScopeEnabled ||
      store.events.pendingRestrictionChange(parent.id))
      ? true
      : undefined;
  // 聞くことがない: 会話を引き継いだ子チャットを作るだけ（動かさない。名前は最初に送った文から付ける runner.send）
  if (!input.text.trim() && !input.attachments?.length) {
    if (!fork && !transcript) throw new Invalid(input.inherit ? `親のチャット「${parentName}」には引き継げる会話がまだありません。聞きたいことを書いてください` : "メッセージか添付ファイルが必要です");
    let sessionId: string | null = null;
    if (fork && copied) {
      const { through } = copied;
      try {
        sessionId = await fork();
      } catch (e) {
        // 親の会話が AI の側にもうなければ、同じところまでを記録で引き継ぐ（文を付けて始める子は chat の handOffUncopied が同じことをする）
        if (!(e instanceof SessionMissingError)) asInvalid(e);
        transcript = transcriptHandoffData(await prepareTranscriptHandoff({ files: deps.files, events: store.events }, parent.id, store.events.list(parent.id), { through }), { fromChatId: parent.id });
        copied = undefined;
      }
    }
    return openChildChat(store, parent, {
      sessionId,
      transcript,
      copied,
      notice,
      noticeRestrictionsChanged,
      eventId: anchorEventId(store, parent.id, input.eventId),
      options: input.options,
      sandboxEnabled: input.sandboxEnabled,
      editScopeEnabled: input.editScopeEnabled,
    });
  }
  const prompt = input.quote?.trim() ? `${quoteBlock(input.quote)}\n\n${input.text}` : input.text;
  const parentChatId = input.placement ? input.placement.parentChatId : parent.id;
  return runner.start({
    // 共通のチャットがほかのプロジェクトに作るときは、そのプロジェクト（親のないチャット。会話は引き継がない）
    projectId: targetProjectId,
    prompt,
    ...(input.title ? { title: input.title } : {}),
    titleText: titleSourceOf(input.text),
    options: input.options,
    provider: providerId,
    sandboxEnabled: input.sandboxEnabled,
    editScopeEnabled: input.editScopeEnabled,
    attachments: input.attachments,
    worktreePath: (input.placement ? input.placement.worktreePath : parent.worktree_path) ?? undefined,
    parentChatId: parentChatId ?? undefined,
    parentEventId: anchorEventId(store, parentChatId, input.eventId) ?? undefined,
    groupId: input.placement?.groupId ?? undefined,
    aiGeneration: input.aiGeneration,
    creatorChain: input.creatorChain,
    // 会話を写すのは作ったあとで待たずに（写し終えるまで作業中として見せ、終わったら送る Runner.start）
    prepareSession: fork,
    notice,
    noticeRestrictionsChanged,
    transcript,
    copied,
  });
}

/**
 * 子チャットを聞いた記録（親の流れの、その記録の下に子チャットのカードを出す）。聞いた記録を指さない作り方では、作る時点の親のいちばん新しい記録
 * （親に記録がまだなければ null = 流れの先頭）。親のないチャットには付けない
 */
function anchorEventId(store: Pick<ChatStoreDeps, "events">, parentChatId: number | null, eventId: number | null): number | null {
  if (parentChatId === null) return null;
  return eventId ?? store.events.latestId(parentChatId);
}

/**
 * 聞かずに開く子チャット: 親の会話を写したセッション（記録で引き継ぐなら、その記録）を持たせて作り、引き継いだお知らせだけを残す
 * （作業は動かさない。名前は空 = 最初に送った文から付ける）
 */
function openChildChat(
  store: Pick<ChatStoreDeps, "chats" | "events" | "settings" | "projects" | "groups" | "aiDefaults">,
  parent: Chat,
  init: {
    sessionId: string | null;
    transcript?: ChatEventDataOf<"transcript_handoff">;
    copied?: ChatEventDataOf<"conversation_copied">;
    notice: string;
    noticeRestrictionsChanged?: true;
    eventId: number | null;
    options?: ChatOptionsPatch;
    sandboxEnabled?: boolean;
    editScopeEnabled?: boolean;
  },
): Chat {
  const project = store.projects.get(parent.project_id)!;
  const created = store.chats.create({
    project_id: parent.project_id,
    // 親の会話を写したセッションなので、親と同じ AI（プロジェクトの AI と違うことがある）
    provider: parent.provider,
    title: "",
    status: "completed",
    ...resolveChatOptions(store.settings.get(), parent.provider, store.aiDefaults.of(project.id), init.options),
    group_id: null,
    worktree_path: parent.worktree_path,
    parent_chat_id: parent.id,
    parent_event_id: init.eventId,
    note_path: null,
    sandbox_enabled: init.sandboxEnabled,
    edit_scope_enabled: init.editScopeEnabled,
  });
  store.events.add(created.id, { type: "notice", message: init.notice, ...(init.noticeRestrictionsChanged ? { restrictions_changed: true } : {}) });
  if (init.transcript) store.events.add(created.id, { type: "transcript_handoff", ...init.transcript });
  if (init.copied) store.events.add(created.id, { type: "conversation_copied", ...init.copied });
  // コンテキストの上限はモデルで決まるので、親と違うモデルなら写さない（最初の作業で分かる）
  const context_window = created.model === parent.model ? parent.context_window : null;
  return store.chats.update(created.id, { session_id: init.sessionId, branch: parent.branch, context_window });
}
