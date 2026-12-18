import { Fragment } from "react";
import type { Chat } from "@shared/chat/types";
import type { OptionProps } from "@/foundation/ui/kit/list/useRovingList";
import { TaskStateBadge } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";
import type { ChatBucket } from "@/features/chatList/ui/buckets";
import { PaletteProjectMark } from "@/features/chatList/ui/PaletteChatParts";
import { bucketCountsLabel } from "./activeChatsView";
import { ActiveChatRow } from "./ActiveChatRow";
import type { ActiveChatsListState } from "./useActiveChatsList";

/** まとまりの並べ方（置き方が決める） */
export interface ActiveChatSectionsLook {
  /** いくつかのプロジェクトのチャットが混ざりうる（まとめないときの行と、タスクの枠の見出しにプロジェクト名を出す） */
  showProject: boolean;
  /** ⌘⇧A の listbox の中の行の属性（渡せば li で平らに並べ、見出しは role="presentation"） */
  optionOf?: (chat: Chat) => OptionProps;
  /** ↑↓ で選んでいる行のチャット */
  activeId?: number | null;
}

/**
 * まとまりの見出しと行。まとめない = 見出しなし / プロジェクト別 = プロジェクトの見出し（印・名前・右に状態ごとの数）/
 * タスク別 = タスクの枠（見出しに番号と名前・タスクの状態のバッジ・件数。プロジェクトが混ざるときはプロジェクト名も。中の行は字下げ）。
 * listbox の中は入れ子の group を作らず平らに並べ、枠の見た目はクラスで付ける
 */
export function ActiveChatSections({ sections, list, look }: { sections: readonly ChatBucket[]; list: ActiveChatsListState; look: ActiveChatSectionsLook }) {
  return sections.map((section) => {
    const inTask = section.kind === "task" || section.kind === "untasked";
    const rowLook = { showProject: look.showProject && section.kind === "all", showTask: !inTask, inTask };
    return (
      <Fragment key={section.key}>
        <SectionHead section={section} showProject={look.showProject} />
        {section.chats.map((chat) => (
          <ActiveChatRow key={chat.id} chat={chat} list={list} look={rowLook} option={look.optionOf?.(chat)} active={look.activeId === chat.id} />
        ))}
      </Fragment>
    );
  });
}

/** まとまりの見出し（まとめないときはなし）。土台の .palette-project-head の見た目を、プロジェクトとタスクの枠で使う */
function SectionHead({ section, showProject }: { section: ChatBucket; showProject: boolean }) {
  const { projectName } = useProjects();
  if (section.kind === "project" && section.projectId !== undefined) {
    return (
      <li className="palette-project-head" role="presentation">
        <PaletteProjectMark projectId={section.projectId} />
        <span>{section.label}</span>
        <span className="palette-project-head-counts">{bucketCountsLabel(section.counts)}</span>
      </li>
    );
  }
  if (section.kind !== "task" && section.kind !== "untasked") return null;
  return (
    <li className="palette-project-head active-chat-task-head" role="presentation" title={section.title}>
      <span className="palette-label">{section.label}</span>
      {section.task && <TaskStateBadge state={section.task.state} />}
      <span className="palette-project-head-counts">
        {showProject && section.projectId !== undefined && (
          <>
            <PaletteProjectMark projectId={section.projectId} /> {projectName(section.projectId)} ·{" "}
          </>
        )}
        {section.chats.length} 件
      </span>
    </li>
  );
}
