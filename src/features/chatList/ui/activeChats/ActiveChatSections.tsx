import { Fragment } from "react";
import { nearestProgress } from "@shared/chat/chatProgress";
import type { Chat } from "@shared/chat/types";
import type { OptionProps } from "@/foundation/ui/kit/list/useRovingList";
import { TaskStateBadge, TaskWaitMark } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";
import type { ChatBucket } from "@/features/chatList/ui/buckets";
import { PaletteProjectMark } from "@/features/chatList/ui/PaletteChatParts";
import { bucketCountsLabel } from "./activeChatsView";
import { ActiveChatRow } from "./ActiveChatRow";
import type { ActiveChatsListState } from "./useActiveChatsList";

/**
 * まとまりの並べ方（置き方が決める）。listbox = ⌘⇧A の listbox の中（li で平らに並べ、見出しは role="presentation"。行の属性と ↑↓ で選んでいる行を渡す）/
 * sections = 見出しの組の下（まとまりごとに section で包む）
 */
export type ActiveChatSectionsLook = {
  /** いくつかのプロジェクトのチャットが混ざりうる（activeChatsView の multiProject。まとめないときの行と、タスクの枠の見出しにプロジェクト名を出す） */
  showProject: boolean;
} & ({ form: "listbox"; optionOf: (chat: Chat) => OptionProps; activeId: number | null } | { form: "sections" });

/**
 * まとまりの見出しと行。まとめない = 見出しなし / プロジェクト別 = プロジェクトの見出し（印・名前・右に状態ごとの数）/
 * タスク別 = タスクの枠（見出しに番号と名前・タスクの状態のバッジ・完了待ちの砂時計・件数。プロジェクトが混ざるときはプロジェクト名も。中の行は字下げ）。
 * listbox の中（⌘⇧A）は入れ子の group を作らず平らに並べ、枠の見た目はクラスで付ける。listbox でないとき（見出しの組の下）は、まとまりごとに section で包む
 */
export function ActiveChatSections({ sections, list, look }: { sections: readonly ChatBucket[]; list: ActiveChatsListState; look: ActiveChatSectionsLook }) {
  const listbox = look.form === "listbox";
  const progress = nearestProgress(sections.flatMap((s) => s.chats));
  return sections.map((section) => {
    const inTask = section.kind === "task" || section.kind === "untasked";
    const rowLook = { showProject: look.showProject && section.kind === "all", showTask: !inTask, inTask };
    const head = <SectionHead section={section} showProject={look.showProject} listbox={listbox} />;
    const rows = section.chats.map((chat) => (
      <ActiveChatRow key={chat.id} chat={chat} list={list} look={rowLook} progress={progress.get(chat.id) ?? null} option={listbox ? look.optionOf(chat) : undefined} active={listbox && look.activeId === chat.id} />
    ));
    if (listbox) {
      return (
        <Fragment key={section.key}>
          {head}
          {rows}
        </Fragment>
      );
    }
    return (
      <section key={section.key} className="active-chat-section" aria-label={section.kind === "all" ? undefined : section.label}>
        {head}
        {rows}
      </section>
    );
  });
}

/** まとまりの見出し（まとめないときはなし）。土台の .palette-project-head の見た目を、プロジェクトとタスクの枠で使う。listbox の中は li role="presentation"、ほかは div */
function SectionHead({ section, showProject, listbox }: { section: ChatBucket; showProject: boolean; listbox: boolean }) {
  const { projectName } = useProjects();
  const Head = listbox ? "li" : "div";
  const role = listbox ? "presentation" : undefined;
  if (section.kind === "project" && section.projectId !== undefined) {
    return (
      <Head className="palette-project-head" role={role}>
        <PaletteProjectMark projectId={section.projectId} />
        <span>{section.label}</span>
        <span className="palette-project-head-counts">{bucketCountsLabel(section.counts)}</span>
      </Head>
    );
  }
  if (section.kind !== "task" && section.kind !== "untasked") return null;
  return (
    <Head className="palette-project-head active-chat-task-head" role={role} title={section.title}>
      <span className="palette-label">{section.label}</span>
      {section.task?.state && <TaskStateBadge state={section.task.state} />}
      <TaskWaitMark task={section.task} look="icon" />
      <span className="palette-project-head-counts">
        {showProject && section.projectId !== undefined && (
          <>
            <PaletteProjectMark projectId={section.projectId} /> {projectName(section.projectId)} ·{" "}
          </>
        )}
        {section.chats.length} 件
      </span>
    </Head>
  );
}
