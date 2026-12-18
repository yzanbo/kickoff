import "./StateChatsPopover.css";
import type { ReactNode, RefObject } from "react";
import type { Chat } from "@shared/chat/types";
import { ACTIVE_URGENCY, URGENCY_ORDER } from "@shared/chatList/urgency";
import { cx } from "@/foundation/ui/lib/cx";
import { relativeTime } from "@/foundation/ui/lib/time";
import { COLUMN_LOOKS, type StateTone } from "@shared/chat/stateLooks";
import { Popover } from "@/foundation/ui/kit/Popover";
import { ChatLabel, ChatStateMark } from "@/features/chat/ui";
import { type ApprovalIndex } from "@shared/chat/stateCounts";
import { bucketChats, type BucketHead, type ChatBucket } from "./buckets";
import { BucketChip } from "./StateChip";
import { ChildDepthMark } from "@/features/childChats/ui";
import { ProjectMarkedName, useProjects } from "@/features/projects/ui";
import type { Project } from "@shared/projects/types";
import { groupByProject } from "./stateChatsGrouping";
import { stateCountsLabel } from "@/features/chatList/ui/activeChats/activeChatsView";

/** 状態のまとまりの色（カンバンの列と同じ。いちばん下の「アーカイブ済み」は控えめな灰。画面の見出しの状態ごとの数 StateStats でも使う） */
export const bucketTone = (bucket: Pick<BucketHead, "column">): StateTone => (bucket.column ? COLUMN_LOOKS[bucket.column].tone : "read");

/**
 * チャットを状態ごとに分ける（bucketChats。チャットのないまとまりは出さない。中は最後に動いた順）。数え方はカンバンの列と同じで、状態ごとの数（stateCounts）とそろう。
 * 初めは作業中・回答待ち・未読・失敗だけ（アーカイブしたものと既読は入れない。画面の見出しの状態ごとの数・見出しの右端のボタンの一覧）。
 * all なら既読と、いちばん下にアーカイブ済みも並べ、渡したチャットをすべて出す（右のパネルのタブのまとまりのチップ。そのまとまりのチャットの一覧）
 */
export function chatsByState(chats: readonly Chat[], pending: ApprovalIndex, { all = false }: { all?: boolean } = {}): ChatBucket[] {
  return bucketChats(chats, { pending, by: "status", columns: all ? URGENCY_ORDER : ACTIVE_URGENCY, archived: all ? "tail" : "drop" });
}

/** チャットをプロジェクト（projects の並び = サイドバーの並び）ごとに分け、その中を状態ごとに分ける（作業中・回答待ち・未読・失敗のないプロジェクトは出さない） */
export function chatsByProjectAndState(chats: readonly Chat[], pending: ApprovalIndex, projects: readonly Pick<Project, "id" | "name">[]): ProjectStateSections[] {
  return groupByProject(chats, (chat) => chat.project_id, projects)
    .map((g) => ({ project: g.project, sections: chatsByState(g.items, pending) }))
    .filter((g) => g.sections.length > 0);
}

/**
 * 状態ごとにまとめたチャットの一覧（見出しの下に「作業中」「回答待ち」「未読」と、それぞれのチャット）。
 * 画面の見出しの状態ごとの数（StateStats）と、右のパネルのタブのまとまりの名前のチップで共通。行を押すと onOpen。
 * 行の左には、サイドバーの行と同じ状態の印（StatusSlot。作業中は回るリング、作業中のまま未読があれば緑の点を重ねる）を出す。
 * 子チャットは名前の前に「子」「孫」「ひ孫」のバッジ（ChildDepthMark）を出す（親の中でなく 1 行で並ぶので、子チャットだと分かるように）。
 * showProject なら行にプロジェクト名も出し、タスクの番号の前にも付ける（いくつかのプロジェクトのチャットが混ざるとき。「kickoff 0063」）。
 * byProject を渡すと sections の代わりに、プロジェクトの見出し（印・名前・右に状態ごとの数）の下に状態ごとのまとまりを並べる（行にプロジェクト名は出さない）。
 * 開いた要素（anchor）の下に、左端をそろえて出す
 */
/** プロジェクトごとにまとめたときの 1 つのプロジェクトと、その中の状態ごとのまとまり */
export interface ProjectStateSections {
  project: Pick<Project, "id" | "name">;
  sections: ChatBucket[];
}

export function StateChatsPopover({
  title,
  anchor,
  sections,
  byProject,
  showProject = false,
  emptyText = "作業中・回答待ち・未読・失敗のチャットはありません",
  onOpen,
  onClose,
  className,
  header,
}: {
  title: string;
  /** 開いた要素（画面の見出しの状態ごとの数・タブのまとまりのチップ） */
  anchor: RefObject<HTMLElement | null>;
  sections: ChatBucket[];
  /** プロジェクトごとにまとめる（渡せば sections は使わない） */
  byProject?: ProjectStateSections[];
  showProject?: boolean;
  /** チャットがないときの文 */
  emptyText?: string;
  /** いちばん下の新しいチャットのボタン（文と、押したとき。一覧は閉じてから呼ぶ） */
  onOpen: (chat: Chat) => void;
  onClose: () => void;
  className?: string;
  /** 一覧の上に置くもの（すべてのプロジェクト / このプロジェクトの切り替えなど） */
  header?: ReactNode;
}) {
  const empty = byProject ? byProject.length === 0 : sections.length === 0;
  const open = (chat: Chat) => {
    onClose();
    onOpen(chat);
  };
  return (
    <Popover anchor={anchor} gap={6} title={title} label={title} className={cx("state-chats-popover", className)} onClose={onClose}>
      {header}
      {empty && <p className="state-chats-empty muted">{emptyText}</p>}
      {byProject
        ? byProject.map(({ project, sections: projectSections }) => (
            <section key={project.id} className="state-chats-project-group">
              <h3 className="state-chats-project-head">
                <ProjectMarkedName project={project} nameClassName="state-chats-project-name" />
                <span className="state-chats-project-counts muted">{stateCountsLabel(projectSections.map((section) => ({ label: section.label, count: section.chats.length })))}</span>
              </h3>
              {projectSections.map((section) => (
                <StateSection key={section.key} section={section} showProject={false} onOpen={open} />
              ))}
            </section>
          ))
        : sections.map((section) => <StateSection key={section.key} section={section} showProject={showProject} onOpen={open} />)}
    </Popover>
  );
}

/** 状態の見出しのバッジと、そのチャットの行 */
function StateSection({ section, showProject, onOpen }: { section: ChatBucket; showProject: boolean; onOpen: (chat: Chat) => void }) {
  const { projectName } = useProjects();
  return (
    <section className="state-chats-section">
      <h3 className="state-chats-head">
        <BucketChip bucket={section} tone={bucketTone(section)} count={section.chats.length} chats={section.chats} />
      </h3>
      {section.chats.map((chat) => (
        <button key={chat.id} type="button" className="state-chats-row" onClick={() => onOpen(chat)}>
          {/* サイドバーの行と同じ状態の印（見出しのバッジの印の真下。見出しの状態と同じでも、行ごとにひと目で分かるように） */}
          <ChatStateMark chat={chat} />
          {/* 子チャット・孫チャットは、名前の前に深さのバッジ（サイドバーの絞り込みの行・⌘⇧A と同じ。乗せると親の名前） */}
          {chat.parent_chat_id !== null && <ChildDepthMark chat={chat} />}
          <span className="state-chats-title">
            <ChatLabel chat={chat} project={showProject ? projectName(chat.project_id) : null} />
          </span>
          {showProject && <span className="state-chats-project muted">{projectName(chat.project_id)}</span>}
          <span className="state-chats-time muted">{relativeTime(chat.active_at, { style: "short" })}</span>
        </button>
      ))}
    </section>
  );
}
