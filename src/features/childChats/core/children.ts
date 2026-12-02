// 子チャット: チャットの寄り道の質問を、親に紐づいた別のチャットで聞く（親の作業を止めずに並行して動く。何往復でも会話でき、
// 結果は自分で選んで親に渡す）。親の会話を引き継ぐなら、親のいちばん新しい「最後まで終わった作業」の時点から会話を写して始める。
// 聞くことがなければ（文も添付もない）、会話を写した子チャットを作るだけで動かさない（開いてから書いて送る）
import type { Attachment, Chat, ChatOptionsPatch } from "@shared/chat/types";
import type { ProviderId } from "@shared/settings/types";
import { resolveChatOptions } from "@shared/ai/chatOptions";
import type { AiChatRelation } from "@shared/chat/aiCreateChat";
import { forkFrom, resumePointBefore, workdirOf, type ChatStoreDeps } from "@/features/chat/core/index";
import { asInvalid, Invalid } from "@/foundation/core/errors";
import type { ChatRunPort } from "@/features/chat/core/index";
import { CHILD_FORK_KEEP, type AgentProvider } from "@/features/ai/core";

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
  /** 動かす AI（省けば会話を写す元のチャットの AI。違う AI なら会話は引き継げない） */
  provider?: ProviderId;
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
 * 子チャットを作って動かす（作業場所は親と同じ。グループには入れない）。親の会話を引き継ぐときは、親の最後まで終わった作業の時点から
 * 会話を写す（親が作業中でも、1 つ前の終わった時点から始められる）。引き継げない（まだ終わった作業がない・分岐できないプロバイダー）
 * ときは、選んだ文と質問だけで始め、そのことをお知らせに残す
 */
export async function startChildChat(
  deps: { store: Pick<ChatStoreDeps, "chats" | "events" | "settings" | "projects" | "groups" | "aiDefaults">; runner: ChatRunPort; providers: Record<ProviderId, AgentProvider> },
  parent: Chat,
  input: ChildChatInput,
): Promise<Chat> {
  const { store, runner, providers } = deps;
  const project = store.projects.get(parent.project_id);
  const parentName = parent.title || "（名前なし）";
  // 子でないところ（兄弟・親のないチャット）に作るときは、親ではなく「作ったチャット」として書く（どこから来たか分かるように）
  const asChild = !input.placement || input.placement.relation === "child";
  // 動かす AI（既定は親と同じ）。違う AI には会話を写せない（会話の記録は AI ごと）ので、引き継がずに依頼の文で始める
  const providerId = input.provider ?? parent.provider;
  const otherAi = providerId !== parent.provider;
  // 親の会話を写す手順（写すのは親の記録の大きさに比例して時間がかかる。会話が長いと数十秒）
  let fork: (() => Promise<string>) | undefined;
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
    // 親の最後まで終わった作業の終わり（そのあとでコンテキストを消去していれば、引き継げる会話はない）
    const point = resumePointBefore(store.events.list(parent.id));
    const provider = providers[parent.provider];
    const { session_id: from, message_id: at } = point ?? {};
    if (from && at && provider.fork) {
      const workdir = workdirOf(parent, project);
      // 子チャットは最新の区切り（最後の圧縮の要約とそのあと）だけを写す
      fork = () => forkFrom(provider, { session_id: from, message_id: at }, workdir, { keep: CHILD_FORK_KEEP });
    } else {
      notice = asChild
        ? `親のチャット「${parentName}」には引き継げる会話がまだないので、選択部分だけで始めました`
        : `チャット「${parentName}」から作りました（引き継げる会話がまだないので、依頼の文だけで始めました）`;
    }
  }
  // 聞くことがない: 会話を写した子チャットを作るだけ（動かさない。名前は最初に送った文から付ける runner.send）
  if (!input.text.trim() && !input.attachments?.length) {
    if (!fork) throw new Invalid(input.inherit ? `親のチャット「${parentName}」には引き継げる会話がまだありません。聞きたいことを書いてください` : "メッセージか添付ファイルが必要です");
    const sessionId = await fork().catch(asInvalid);
    return openChildChat(store, parent, { sessionId, notice, eventId: anchorEventId(store, parent.id, input.eventId), options: input.options });
  }
  const prompt = input.quote?.trim() ? `${quoteBlock(input.quote)}\n\n${input.text}` : input.text;
  const parentChatId = input.placement ? input.placement.parentChatId : parent.id;
  return runner.start({
    // 共通のチャットがほかのプロジェクトに作るときは、そのプロジェクト（親のないチャット。会話は引き継がない）
    projectId: input.placement?.projectId ?? parent.project_id,
    prompt,
    ...(input.title ? { title: input.title } : {}),
    titleText: titleSourceOf(input.text),
    options: input.options,
    provider: providerId,
    attachments: input.attachments,
    worktreePath: (input.placement ? input.placement.worktreePath : parent.worktree_path) ?? undefined,
    parentChatId: parentChatId ?? undefined,
    parentEventId: anchorEventId(store, parentChatId, input.eventId) ?? undefined,
    groupId: input.placement?.groupId ?? undefined,
    aiGeneration: input.aiGeneration,
    // 会話を写すのは作ったあとで待たずに（写し終えるまで作業中として見せ、終わったら送る Runner.start）
    prepareSession: fork,
    notice,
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

/** 聞かずに開く子チャット: 親の会話を写したセッションを持たせて作り、引き継いだお知らせだけを残す（作業は動かさない。名前は空 = 最初に送った文から付ける） */
function openChildChat(store: Pick<ChatStoreDeps, "chats" | "events" | "settings" | "projects" | "groups" | "aiDefaults">, parent: Chat, init: { sessionId: string; notice: string; eventId: number | null; options?: ChatOptionsPatch }): Chat {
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
  });
  store.events.add(created.id, { type: "notice", message: init.notice });
  return store.chats.update(created.id, { session_id: init.sessionId, branch: parent.branch, context_window: parent.context_window });
}
