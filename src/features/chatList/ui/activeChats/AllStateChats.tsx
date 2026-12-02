import { useState } from "react";
import { Activity } from "lucide-react";
import type { Project } from "@shared/projects/types";
import { openChat, useChatStates } from "@/features/chat/ui";
import { StateChatsPopover, chatsByState, type ProjectStateSections } from "@/features/chatList/ui/StateChatsPopover";
import { StateChatsGroupingButton, useStateChatsGrouping } from "@/features/chatList/ui/StateChatsGroupingControls";
import { groupByProject } from "@/features/chatList/ui/stateChatsGrouping";
import { WaitingCountBadge } from "./ActiveChatsButton";
import { useAllProjectChats, useAllProjects, useAllWaiting } from "./useAllWaiting";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { usePopover } from "@/foundation/ui/kit/Popover";
import { Segmented } from "@/foundation/ui/kit/Segmented";

type Scope = "all" | "project";

/**
 * プロジェクトの見出しの右端のボタン: 押すと、左の状態ごとの数（StateStats）と同じ一覧（StateChatsPopover）を、すべてのプロジェクトのチャットで開く。
 * 一覧の上の切り替えで、このプロジェクトだけにもできる（開くたびに「すべてのプロジェクト」から）。
 * すべてのプロジェクトのときは、まとめ方（設定・⌘⇧A と同じ値。右の切り替えでも替えられる）がプロジェクトごとなら、
 * プロジェクトの見出し（サイドバーの並び）の下を状態ごとに分ける。
 * 右上にすべてのプロジェクトの要対応の数（useAllWaiting）。数えるプロジェクトは ⌘⇧A の「すべて」と同じ（useAllProjectChats）
 */
export function AllStateChats({ project }: { project: Pick<Project, "id" | "name"> }) {
  // 右上の要対応の数は、すべてのプロジェクトのもの（ほかのプロジェクトに要対応があるかを見るため）
  const waiting = useAllWaiting();
  const { pending } = useChatStates();
  const { anchor: popoverAnchor, ...popover } = usePopover<HTMLSpanElement>();
  const [scope, setScope] = useState<Scope>("all");
  const allChats = useAllProjectChats();
  const allProjects = useAllProjects();
  const [grouping] = useStateChatsGrouping();
  const chats = scope === "all" ? allChats : allChats.filter((c) => c.project_id === project.id);
  // 1 つのプロジェクトだけのときは、プロジェクトで分けても見出しが 1 つ増えるだけなので状態ごとだけ
  const byProject = scope === "all" && grouping === "project";
  const sections = popover.open && !byProject ? chatsByState(chats, pending) : [];
  const projectSections: ProjectStateSections[] | undefined =
    popover.open && byProject
      ? groupByProject(chats, (c) => c.project_id, allProjects)
          .map((g) => ({ project: g.project, sections: chatsByState(g.items, pending) }))
          .filter((g) => g.sections.length > 0)
      : undefined;
  const note = waiting.count > 0 ? `（要対応 ${waiting.count} 件）` : "";
  const label = `すべてのプロジェクトの状態ごとのチャット${note}`;
  return (
    <span ref={popoverAnchor} className="active-chats-button">
      <IconButton
        icon={Activity}
        label={label}
        title={`${label}（作業中・回答待ち・未読。数はすべてのプロジェクトの回答待ち・未読）`}
        aria-haspopup="dialog"
        aria-expanded={popover.open}
        onClick={() => {
          // 開くたびに、すべてのプロジェクトから
          if (!popover.open) setScope("all");
          popover.toggle();
        }}
      />
      <WaitingCountBadge waiting={waiting} />
      {popover.open && (
        <StateChatsPopover
          title="状態ごとのチャット"
          anchor={popoverAnchor}
          sections={sections}
          byProject={projectSections}
          showProject={scope === "all"}
          emptyText={scope === "all" ? "どのプロジェクトにも、作業中・回答待ち・未読のチャットはありません" : undefined}
          onOpen={(c) => openChat(c)}
          onClose={popover.close}
          header={
            <div className="state-chats-toolbar">
              <Segmented
                className="state-chats-scope"
                label="どのプロジェクトのチャットを出すか"
                value={scope}
                onChange={setScope}
                options={[
                  { value: "all", label: "すべてのプロジェクト" },
                  { value: "project", label: project.name, tip: `${project.name}（このプロジェクトだけ）` },
                ]}
              />
              <StateChatsGroupingButton disabled={scope !== "all"} />
            </div>
          }
        />
      )}
    </span>
  );
}
