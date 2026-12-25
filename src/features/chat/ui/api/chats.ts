import type { ChatEventOf } from "@shared/chat/chatEvent";
import type { TodoResolutionInput } from "@shared/chat/contract";
import type { Chat, ChatPatch, ChatRestrictionsBody, FeedItem, GitHubLink, SearchHit } from "@shared/chat/types";
import type { ChatDetail, ChatDetailQuery, ChatEventPage, ChatEventsQuery, ChatTexts, ChatTranscript } from "@shared/chat/detail";
import type { NewChatBody } from "@shared/chat/send";
import type { TrashedResult } from "@shared/trash/types";
import { withSendExtras } from "@/features/chat/ui/send/sendExtras";
import { request, withQuery } from "@/foundation/ui/api/http";

const patchChat = (chatId: number, patch: ChatPatch) => request<Chat>("PATCH", `/api/chats/${chatId}`, patch);

/** チャット（一覧・始める・詳細・名前・グループ・固定・アーカイブ・既読・移動・削除）と、やり取りの検索（コアの routes/chats.ts） */
export const chatsApi = {
  /**
   * 全プロジェクトのチャット（最後に動いた順にすべて。画面はチャットの店 stores/chats.ts で 1 回だけ読み、あとは知らせで直す）。
   * archived: アーカイブ済みだけ（省けばアーカイブしていないものだけ）
   */
  allChats: (opts: { archived?: boolean } = {}) => request<Chat[]>("GET", withQuery("/api/chats", { archived: opts.archived })),
  /** チャットのやり取り（自分の発言と AI の返答）の全文検索。scope で、そのプロジェクト・チャットだけに絞る */
  search: (q: string, scope: { projectId?: number; chatId?: number } = {}) =>
    request<SearchHit[]>("GET", withQuery("/api/search", { q, project_id: scope.projectId, chat_id: scope.chatId })),
  /** フィード（全プロジェクトの画面）: チャットごとのメインエージェントの最新の返答 1 件の初めの部分。返答の新しい順 */
  feed: (limit?: number) => request<FeedItem[]>("GET", withQuery("/api/feed", { limit })),
  startChat: (projectId: number, body: NewChatBody) => request<Chat>("POST", `/api/projects/${projectId}/chats`, withSendExtras(body satisfies NewChatBody)),
  /** チャットの詳細（記録・回答待ち・作業中の様子。作業中の様子は SSE の chat_live で追いかける。query を省けば記録はすべて。つなぎ直したときは after で切れていた間の分だけ） */
  chatDetail: (id: number, query: ChatDetailQuery = {}) => request<ChatDetail>("GET", withQuery(`/api/chats/${id}`, { ...query })),
  /** チャットの記録の一部分（さかのぼる・間をすべて・遠い所の前後・下へ伸ばす・サブエージェントの中。開いたときに末尾だけを読んだあと） */
  chatEvents: (id: number, query: ChatEventsQuery) => request<ChatEventPage>("GET", withQuery(`/api/chats/${id}/events`, { ...query })),
  /** チャットの中の検索で探す本文（before より前の自分の発言とメインの返答だけ） */
  chatTexts: (id: number, before: number) => request<ChatTexts>("GET", withQuery(`/api/chats/${id}/texts`, { before })),
  /** チャットのやり取りの記録（自分の発言と AI の返答を古い順に並べた Markdown。右クリックの「全部のやり取りをコピー」） */
  chatTranscriptMarkdown: (id: number) => request<ChatTranscript>("GET", `/api/chats/${id}/transcript`),
  // 名前・グループ・固定・アーカイブはどれも PATCH（プロジェクトと同じ形）
  renameChat: (chatId: number, title: string) => patchChat(chatId, { title }),
  pinChat: (chatId: number, pinned: boolean) => patchChat(chatId, { pinned }),
  /**
   * groupId を渡すと、一緒にグループも変える（null = 外す。コアは先に全部を確かめるので、断られたらどちらも変わらない）。
   * cancelReservations = 作業場所を移す予約を取りやめてからしまう（予約があると確かめて答えたときだけ付ける。付けなければ、予約があると断られる）
   */
  archiveChat: (chatId: number, archived = true, groupId?: number | null, { cancelReservations = false }: { cancelReservations?: boolean } = {}) =>
    patchChat(chatId, { archived, group_id: groupId, ...(cancelReservations ? { cancel_reservations: true } : {}) }),
  setChatGroup: (chatId: number, groupId: number | null) => patchChat(chatId, { group_id: groupId }),
  /** eventId: 一番下まで見た記録（それより新しい返答があれば、未読のまま） */
  markSeen: (chatId: number, eventId?: number) => request<Chat>("POST", `/api/chats/${chatId}/seen`, eventId === undefined ? undefined : { event_id: eventId }),
  /** 未読の印だけを消す（残っている失敗は確認したにしない。見出しの右クリックでまとめて既読にするとき） */
  clearUnread: (chatId: number) => request<Chat>("POST", `/api/chats/${chatId}/seen`, { keep_failure: true }),
  markUnseen: (chatId: number) => request<Chat>("POST", `/api/chats/${chatId}/unseen`),
  /** 手動の並び（サイドバーの並び順「手動順」）を ids の順にする（並べたチャットが並びの順に返る） */
  reorderChats: (projectId: number, ids: number[]) => request<Chat[]>("PUT", `/api/projects/${projectId}/chats/order`, { ids }),
  /**
   * チャットを別のプロジェクトへ移す（グループ・作業場所は外れ、移した先の本体で作業する。会話は続く）。groupId を渡すと、一緒に移す先のグループへ入れ、
   * restore なら、アーカイブ済みのものを一緒に戻す（コアは移す前に全部を確かめるので、断られたらどれも変わらない）
   */
  moveChat: (chatId: number, projectId: number, { groupId, restore }: { groupId?: number; restore?: boolean } = {}) =>
    request<Chat>("POST", `/api/chats/${chatId}/move`, { project_id: projectId, group_id: groupId, ...(restore ? { archived: false } : {}) }),
  /** チャットを Kickoff のゴミ箱へ入れる（子チャットも。3 日は戻せる）。入れたゴミ箱の ID を返す。cancelReservations = 作業場所を移す予約を先に取りやめる（付けなければ、予約があると断られる） */
  deleteChat: (chatId: number, { cancelReservations = false }: { cancelReservations?: boolean } = {}) =>
    request<TrashedResult>("DELETE", withQuery(`/api/chats/${chatId}`, { cancel_reservations: cancelReservations ? "1" : undefined })),
  /** チャットに issue・PR を結び付ける（並び順は変えない） */
  setChatGitHub: (chatId: number, link: GitHubLink) => request<Chat>("PUT", `/api/chats/${chatId}/github`, link),
  /** チャットの結び付きを外す */
  clearChatGitHub: (chatId: number) => request<Chat>("DELETE", `/api/chats/${chatId}/github`),
  /** ToDo に手で印を付ける（できたにする・隠す・戻す。作業中は 409） */
  resolveTodos: (chatId: number, items: TodoResolutionInput[]) => request<ChatEventOf<"todo_resolution">[]>("POST", `/api/chats/${chatId}/todo-resolutions`, { items }),
  /** チャットの制限（コマンドのサンドボックス・編集先の制限）を変える（ローカル Mac 専用。作業中・共通・［AI で整える］・アーカイブ済みは 409） */
  updateRestrictions: (chatId: number, body: ChatRestrictionsBody) => request<Chat>("PUT", `/api/chats/${chatId}/restrictions`, body),
  /** 自動圧縮の上限（トークン数。null = AI の既定）を変える（作業中もよく、次の作業から効く） */
  setAutoCompact: (chatId: number, tokens: number | null) => request<Chat>("PUT", `/api/chats/${chatId}/auto-compact`, { auto_compact_tokens: tokens }),
};
