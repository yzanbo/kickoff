import "./ChatCard.css";
import { busyWithUnread } from "@shared/chat/state";
import type { AgentState, Chat, FeedItem } from "@shared/chat/types";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { ProviderId } from "@shared/settings/types";
import { ChatLabel, LinkedItemChip, type ChatTitleEditor, ChatTitleInput, StatusSlot, TaskWaitMark } from "@/features/chat/ui";
import { ModelName } from "@/features/ai/ui";
import { formatFullDateTime } from "@/foundation/ui/lib/time";
import { RelativeTime } from "@/foundation/ui/kit/RelativeTime";
import { WorktreeChip } from "@/foundation/ui/workplace/WorktreeChip";
import { cardStatText } from "./cardFields";
import { feedPlainText } from "./feed";
import { StateChip } from "@/features/chatList/ui";
import type { ShowCardField } from "./CardFieldsMenu";
import { GroupChip } from "@/features/groups/ui";
import { ProjectChip } from "@/features/projects/ui";

interface Props {
  chat: Chat;
  state: AgentState;
  /** 全プロジェクトのボードでは、プロジェクトのバッジを出し、タスクの番号の前に付ける */
  projectName?: string;
  /** 回答待ちの数 */
  pending?: number;
  /** 名前をその場で変えている途中のとき */
  rename?: ChatTitleEditor;
  /** 出す項目（ボードの操作の行の「表示項目」） */
  show: ShowCardField;
}

/** カード・リストの行・フィードのカードのチップ（プロジェクト・グループ・作業場所は表示項目で出すものだけ。結び付いた GitHub の issue・PR のチップとアーカイブ済みのバッジはいつも） */
export function CardBadges({ chat, projectName, show }: Pick<Props, "chat" | "projectName" | "show">) {
  return (
    <>
      {projectName !== undefined && show("project") && <ProjectChip id={chat.project_id} name={projectName} />}
      {show("group") && <GroupChip chat={chat} />}
      {show("worktree") && <WorktreeChip chat={chat} />}
      <LinkedItemChip chat={chat} />
      {chat.archived_at && <span className="archived-chip tag" data-look="outline">アーカイブ済み</span>}
    </>
  );
}

/** モデルの名前（"Opus 5.5"。モデルが分からないチャットでは出さない） */
function ModelStat({ provider, model }: { provider: ProviderId; model: string | null }) {
  if (!model) return null;
  return (
    <span className="card-stat">
      <ModelName provider={provider} model={model} />
    </span>
  );
}

/** 詳細の数（モデル・回答待ち・ターン数・API 換算・コンテキスト。表示項目で出すもので、値のあるものだけ） */
export function CardStats({ chat, pending = 0, show }: Pick<Props, "chat" | "pending" | "show">) {
  return (
    <>
      {show("pending") && pending > 0 && <span className="card-pending">回答 {pending}件</span>}
      {show("model") && <ModelStat provider={chat.provider} model={chat.model} />}
      {(["turns", "cost", "context"] as const).map((field) => {
        const text = show(field) ? cardStatText(chat, field) : undefined;
        return text && (
          <span key={field} className="card-stat" title={field === "cost" ? "API 換算（サブスクリプション利用時も API 料金に換算した参考値）" : field === "context" ? "コンテキストの使用率" : undefined}>
            {text}
          </span>
        );
      })}
    </>
  );
}

/** 日時（作成日・最終更新。active は最終更新に出す日時で、フィードは返答の時刻） */
export function CardTimes({ chat, show, active: givenActive }: Pick<Props, "chat" | "show"> & { active?: string }) {
  const active = givenActive ?? chat.active_at;
  return (
    <>
      {show("created") && (
        <span className="card-stat" title={`作成 ${formatFullDateTime(chat.created_at)}`}>
          作成 <RelativeTime iso={chat.created_at} />
        </span>
      )}
      {show("active") && (
        <span className="card-time" title={formatFullDateTime(active)}>
          <RelativeTime iso={active} />
        </span>
      )}
    </>
  );
}

/**
 * ボードのカード・リストの行・フィードのカードの中身（出すものはボードの操作の行の「表示項目」で選ぶ）。状態はサイドバーの行と同じ印（StatusSlot。作業中は回るリング・
 * 回答待ちは！・未読は緑の点、作業中のまま未読なら緑の点を重ねる）を名前の左に、フィードはボードの列の見出しと同じ色のバッジで出す。
 * - card: 状態の印と名前・チップ・バッジ・詳細と日時（何も出さない行は描かない）
 * - row: 名前の後ろにチップ・バッジ・詳細、右に日時
 * - feed: プロジェクト・名前・チップ・バッジ・状態・詳細・返答の時刻、その下に返答の初めの部分（item）
 */
export function ChatCardContent({ layout, chat, state, projectName, pending = 0, rename, show, item }: Props & { layout: "card" | "row" | "feed"; item?: FeedItem }) {
  const mark = show("state") && <StatusSlot state={state} unread={busyWithUnread(chat, state)} />;
  // タスクのチャットは、番号を名前の文の頭に（2 行に折り返して省いても残る）、状態のバッジと完了待ちの砂時計を名前の横に（省く名前と分けて切らない）。
  // 全プロジェクトのボード（projectName がある）は、番号の前にプロジェクトの名前を付ける（「kickoff 0063」）
  const title = (className: string) =>
    rename ? (
      <ChatTitleInput chat={chat} editor={rename} />
    ) : (
      <>
        <ChatLabel chat={chat} nameClassName={className} project={projectName || null} />
        <TaskWaitMark task={chat.task} look="icon" />
      </>
    );
  if (layout === "feed")
    return (
      <>
        <div className="feed-card-head">
          {show("project") && <ProjectChip id={chat.project_id} name={projectName ?? ""} />}
          {title("card-title one-line")}
          <CardBadges chat={chat} show={show} />
          {/* 状態はボードの列の見出しと同じ色のバッジ */}
          {show("state") && (
            <span className="feed-card-state">
              <StateChip state={state} label={STATE_LOOKS[state].label} unread={busyWithUnread(chat, state)} />
            </span>
          )}
          <CardStats chat={chat} show={show} />
          {/* 最終更新の代わりに、この返答の時刻 */}
          <CardTimes chat={chat} show={show} active={item?.created_at} />
        </div>
        <p className="feed-card-text">{feedPlainText(item?.text ?? "")}</p>
      </>
    );
  if (layout === "row")
    return (
      <>
        <div className="list-main">
          {mark}
          {title("card-title one-line")}
          <span className="list-meta">
            <CardBadges chat={chat} projectName={projectName} show={show} />
            <CardStats chat={chat} pending={pending} show={show} />
          </span>
        </div>
        <span className="list-times">
          <CardTimes chat={chat} show={show} />
        </span>
      </>
    );
  const badges = (projectName !== undefined && show("project")) || (show("group") && chat.group_id !== null) || show("worktree") || Boolean(chat.archived_at);
  // 下の行（詳細・日時）に出すものがあるか（なければ行ごと描かず、カードの下に余白を残さない）
  const foot =
    show("active") ||
    show("created") ||
    (show("pending") && pending > 0) ||
    (show("model") && chat.model !== null) ||
    (["turns", "cost", "context"] as const).some((f) => show(f) && cardStatText(chat, f) !== undefined);
  return (
    <>
      <div className="card-title-row">
        {mark}
        {title("card-title")}
      </div>
      {badges && (
        <div className="card-labels">
          <CardBadges chat={chat} projectName={projectName} show={show} />
        </div>
      )}
      {foot && (
        <div className="card-foot">
          <CardStats chat={chat} pending={pending} show={show} />
          <CardTimes chat={chat} show={show} />
        </div>
      )}
    </>
  );
}
