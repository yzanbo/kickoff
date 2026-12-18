import "./StateScopeGroup.css";
import { useRef, useState, type RefObject } from "react";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import { countedColumnOf, stateCounts, type StateCounts } from "@shared/chat/stateCounts";
import { ACTIVE_SCOPE_LABELS, ACTIVE_SCOPES, type ActiveScope } from "@shared/chatList/activeChats";
import { ToneChip } from "@/foundation/ui/kit/ToneChip";
import { useChatStates } from "@/features/chat/ui";
import { ProjectMark } from "@/features/projects/ui";
import { bucketMark } from "@/features/chatList/ui/StateChip";
import { useScopeSources } from "./allProjectChats";
import { ACTIVE_CHAT_STATES } from "./activeChatsView";
import { pressScopeGroup, scopeSummary, totalCount, urgentState, type ScopeChatsOpen, type ScopeTab } from "./scopeChatsModel";
import { ScopeChatsPopover } from "./ScopeChatsPopover";

/** 組の読み上げの名前 */
const GROUP_LABELS: Record<ActiveScope, string> = { project: "このプロジェクトの状態ごとのチャット", all: "すべてのプロジェクトの状態ごとのチャット" };

/**
 * 画面の見出しの、範囲ごとの状態の数の組を並べる（プロジェクトの画面 = ［このプロジェクト・すべて］、全プロジェクトの画面 = ［すべて］）。
 * 数のない組は出さない。ただし組から開いた一覧が開いている間は、数がなくても組（名前だけ）を描き続ける（一覧は基準の要素が消えると閉じるため）。
 * チップを押すと、その組の範囲とその状態のタブで組の下に一覧（ScopeChatsPopover）を開く。組の名前は「全部」のタブ（pressScopeGroup）。
 * 幅による 4 通りの見せ方は CSS（数の欄 .project-stats のコンテナクエリ）だけで切り替える
 */
export function StateScopeGroups({ project, scopes }: { project: Project | null; scopes: readonly ActiveScope[] }) {
  const { pending } = useChatStates();
  const sources = useScopeSources(project);
  const [opened, setOpened] = useState<ScopeChatsOpen | null>(null);
  const projectAnchor = useRef<HTMLDivElement>(null);
  const allAnchor = useRef<HTMLDivElement>(null);
  const anchors: Record<ActiveScope, RefObject<HTMLDivElement | null>> = { project: projectAnchor, all: allAnchor };
  const openSource = opened && sources[opened.scope];
  return (
    <>
      {scopes.map((scope) => {
        const source = sources[scope];
        if (!source) return null;
        const counts = stateCounts(source.chats, pending);
        const openTab = opened?.group === scope ? opened.tab : null;
        if (totalCount(counts) === 0 && openTab === null) return null;
        return (
          <StateScopeGroup
            key={scope}
            anchor={anchors[scope]}
            scope={scope}
            project={project}
            counts={counts}
            runningChats={source.chats.filter((chat) => countedColumnOf(chat, pending) === "running")}
            openTab={openTab}
            onPress={(tab) => setOpened((current) => pressScopeGroup(current, scope, tab))}
          />
        );
      })}
      {opened && openSource && (
        <ScopeChatsPopover anchor={anchors[opened.group]} opened={opened} scopes={scopes} sources={sources} onChange={setOpened} onClose={() => setOpened(null)} />
      )}
    </>
  );
}

/** プロジェクトの画面の見出しの組（左から このプロジェクト・すべて。拡張点 projectHeaderStats。全プロジェクトの画面は board が［すべて］で置く） */
export function ProjectStateScopes({ project }: { project: Project }) {
  return <StateScopeGroups project={project} scopes={ACTIVE_SCOPES} />;
}

/**
 * 1 つの組:組の名前のボタン（組の印・名前・縮めたときの合計）と、状態ごとのチップのボタン（0 のものは出さない。入れ子にしない）。
 * 縮めたときに隠れる状態の名前・数の内訳と組の名前は、乗せたときの説明（data-tip）と読み上げ（aria-label）に出す
 */
function StateScopeGroup({
  anchor,
  scope,
  project,
  counts,
  runningChats,
  openTab,
  onPress,
}: {
  anchor: RefObject<HTMLDivElement | null>;
  scope: ActiveScope;
  project: Project | null;
  counts: StateCounts;
  /** 作業中のチップの印に、作業中のまま未読の緑の点を重ねるか決めるチャット */
  runningChats: readonly Chat[];
  /** この組から開いた一覧のタブ（開いていなければ null） */
  openTab: ScopeTab | null;
  onPress: (tab: ScopeTab) => void;
}) {
  const name = ACTIVE_SCOPE_LABELS[scope];
  const summary = scopeSummary(scope, counts);
  const urgent = urgentState(counts);
  return (
    <div ref={anchor} role="group" aria-label={GROUP_LABELS[scope]} className="state-scope-group" data-scope={scope}>
      <button type="button" className="state-scope-name" aria-expanded={openTab === "all"} aria-label={`${summary}。全部を開く`} data-tip={`${summary}（押すと全部を開く）`} onClick={() => onPress("all")}>
        <ProjectMark project={scope === "project" && project ? project : undefined} className="state-scope-mark" />
        <span className="state-scope-label">{name}</span>
        {urgent && <ToneChip className="state-scope-total" state={COLUMN_LOOKS[urgent].tone} dot label={totalCount(counts)} />}
      </button>
      {ACTIVE_CHAT_STATES.filter((s) => counts[s] > 0).map((s) => {
        const text = `${name}の${COLUMN_LOOKS[s].label} ${counts[s]} 件`;
        return (
          <button key={s} type="button" className="state-scope-chip" aria-expanded={openTab === s} aria-label={`${text}。開く`} data-tip={text} onClick={() => onPress(s)}>
            <ToneChip state={COLUMN_LOOKS[s].tone} icon={bucketMark({ column: s }, s === "running" ? runningChats : [])} label={COLUMN_LOOKS[s].label} count={counts[s]} />
          </button>
        );
      })}
    </div>
  );
}
