import "./NewChatItem.css";
import { SquarePen } from "lucide-react";
import type { CSSProperties } from "react";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { useOpen } from "@/foundation/ui/navigation/openScope";
import { useChatWorkplace } from "@/foundation/ui/workplace/useWorkplace";
import { WORKPLACE_KIND_LABELS, WORKPLACE_SHORT_LABELS } from "@/foundation/ui/workplace/workplace";
import { formatTaskNumber, taskTitle } from "@shared/chat/chatTask";
import { NO_GROUP_LABEL } from "@shared/groups/labels";
import type { NewChatPlace } from "@/features/chat/ui/screen/chatHost";
import { useGroup } from "@/features/groups/ui";


const hueStyle = (hue: number | null | undefined) => (hue === null || hue === undefined ? undefined : ({ "--hue": hue } as CSSProperties));

/** 新しいチャットを始める先のバッジと説明に使う値（つなぐタスク・グループの名前と色・作業場所の短い呼び名と色・作業場所の説明） */
export function useNewChatPlace(place: NewChatPlace, branch: string | null = null) {
  const group = useGroup(place.projectId, place.group);
  const workplace = useChatWorkplace({ project_id: place.projectId, worktree_path: place.worktree ?? null, branch });
  const groupName = group?.name ?? NO_GROUP_LABEL;
  return {
    task: place.task,
    groupName,
    groupHue: group?.hue,
    where: workplace.place.name ? WORKPLACE_SHORT_LABELS[workplace.place.kind] : null,
    workplaceHue: workplace.hue,
    whereText: workplace.place.name ? `${WORKPLACE_KIND_LABELS[workplace.place.kind]}（${workplace.place.name}）` : WORKPLACE_KIND_LABELS.main,
  };
}

/** つなぐタスクの番号・グループのバッジと作業場所のバッジ（「本体」「WT」。色はタブのバッジと同じ）。右クリックのメニューの「新しいチャット」と、サイドバーの「新しいチャット」のボタンで共通 */
export function NewChatPlaceBadges({ place }: { place: ReturnType<typeof useNewChatPlace> }) {
  return (
    <span className="menu-place-badges" aria-hidden>
      {place.task && <span className="menu-place-badge tag">{formatTaskNumber(place.task.number)}</span>}
      <span className="menu-place-badge tag" style={hueStyle(place.groupHue)}>
        {place.groupName}
      </span>
      {place.where && (
        <span className="menu-place-badge tag" style={hueStyle(place.workplaceHue)}>
          {place.where}
        </span>
      )}
    </span>
  );
}

/** place のグループ・作業場所・つなぐタスクで新しいチャットを始める: 開き方 onNewChat があれば place を渡して任せ、なければ open でそのプロジェクトのチャットのパネルに開く */
export function startChatAt(place: NewChatPlace, open: ReturnType<typeof useOpen>, onNewChat?: (place: NewChatPlace) => void): void {
  if (onNewChat) onNewChat(place);
  else open({ kind: "newChat", projectId: place.projectId, groupId: place.group, worktree: place.worktree, task: place.task });
}

/**
 * 右クリックのメニューの「新しいチャット」（チャット・下書き・パネルのタブの右クリック、グループ・No Chat Group・作業場所の見出しとタブのまとまりのチップの右クリックで共通。いちばん上に置く）。
 * どのグループ・作業場所で始めるかが分かるよう、項目の右にグループのバッジと作業場所のバッジを添える（タスクにつなぐときは、その番号も）。
 * branch: 乗せたときの説明に出すブランチ（チャットが最後にいたブランチ。分からなければ作業場所から）。
 * sameAs: 乗せたときの説明の頭（チャットの右クリックは「このチャットと同じ」。見出しの右クリックは空にして、そのグループ・作業場所とだけ言う）。
 * onNewChat: 開き方。省くと、見せている place をそのプロジェクトのチャットのパネルで開く（渡すのは、右クリックしたペインに開くパネルのタブとまとまりのチップだけ）。
 * キーは新しいチャットの項目（chatPanel が一覧に入れる。chat はそれを読まないので id で書く）
 */
export function NewChatItem({
  place,
  branch = null,
  sameAs = "このチャットと同じ",
  onNewChat,
}: {
  place: NewChatPlace;
  branch?: string | null;
  sameAs?: string;
  onNewChat?: (place: NewChatPlace) => void;
}) {
  const info = useNewChatPlace(place, branch);
  const task = info.task ? `タスク「${taskTitle(info.task)}」・` : "";
  const open = useOpen();
  return (
    <MenuItem title={`${sameAs}${task}グループ「${info.groupName}」・作業場所「${info.whereText}」で、新しいチャットを始める`} command="chat.new" onSelect={() => startChatAt(place, open, onNewChat)}>
      <SquarePen size={14} /> 新しいチャット
      <NewChatPlaceBadges place={info} />
    </MenuItem>
  );
}
