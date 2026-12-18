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
import { pressedTab, pressScopeGroup, scopeSummary, showsScopeGroup, totalCount, urgentState, type ScopeChatsOpen, type ScopeTab } from "./scopeChatsModel";
import { ScopeChatsPopover } from "./ScopeChatsPopover";

/**
 * 画面の見出しの、範囲ごとの状態の数の組を並べる（プロジェクトの画面 = ［このプロジェクト・すべて］、全プロジェクトの画面 = ［すべて］）。
 * 数のない組は出さない。ただし組から開いた一覧が開いている間は、数がなくても組（名前だけ）を描き続ける（一覧は基準の要素が消えると閉じるため）。
 * チップを押すと、その組の範囲とその状態のタブで組の下に一覧（ScopeChatsPopover）を開く。組の名前は「全部」のタブ（pressScopeGroup）。
 * 幅による 4 通りの見せ方は CSS（組を並べる欄 .state-scopes のコンテナクエリ）だけで切り替える
 */
function StateScopeGroups({ project, scopes }: { project: Project | null; scopes: readonly ActiveScope[] }) {
  const { pending } = useChatStates();
  const sources = useScopeSources(project);
  const [opened, setOpened] = useState<ScopeChatsOpen | null>(null);
  // 一覧の位置の基準 = 一覧を開いた組（開いた組にだけ渡す）
  const anchor = useRef<HTMLDivElement>(null);
  const openSource = opened && sources[opened.scope];
  // 閉じるキー・外側のクリックで閉じたとき: ピントが一覧の中にあれば、開いたチップ（チップが消えていれば組の名前）へ戻す（ピントの行き場をなくさない）。
  // 外側を押したときは、このあとピントが押した所へ移るので戻さないのと同じになる。行を開いて閉じたとき（onClose）は、開いたチャットにピントを任せて戻さない
  const dismiss = () => {
    const group = anchor.current;
    if (opened && group && document.activeElement?.closest(".scope-chats-popover")) {
      (group.querySelector<HTMLElement>(`[data-tab="${opened.tab}"]`) ?? group.querySelector<HTMLElement>(`[data-tab="any"]`))?.focus();
    }
    setOpened(null);
  };
  return (
    <div className="state-scopes">
      {scopes.map((scope) => {
        const source = sources[scope];
        if (!source) return null;
        const counts = stateCounts(source.chats, pending);
        if (!showsScopeGroup(scope, counts, opened)) return null;
        return (
          <StateScopeGroup
            key={scope}
            anchor={opened?.group === scope ? anchor : undefined}
            scope={scope}
            mark={source.mark}
            counts={counts}
            runningChats={source.chats.filter((chat) => countedColumnOf(chat, pending) === "running")}
            openTab={pressedTab(opened, scope)}
            onPress={(tab) => setOpened((current) => pressScopeGroup(current, scope, tab))}
          />
        );
      })}
      {opened && openSource && (
        <ScopeChatsPopover anchor={anchor} opened={opened} scopes={scopes} sources={sources} onChange={setOpened} onDismiss={dismiss} onClose={() => setOpened(null)} />
      )}
    </div>
  );
}

/** プロジェクトの画面の見出しの組（左から このプロジェクト・すべて。拡張点 projectHeaderStats） */
export function ProjectStateScopes({ project }: { project: Project }) {
  return <StateScopeGroups project={project} scopes={ACTIVE_SCOPES} />;
}

const ALL_PROJECTS_SCOPES: readonly ActiveScope[] = ["all"];

/** 全プロジェクトの画面の見出しの組（範囲は「すべて」だけなので、組の下の一覧に範囲の切り替えは出ない。board が置く） */
export function AllProjectsStateScopes() {
  return <StateScopeGroups project={null} scopes={ALL_PROJECTS_SCOPES} />;
}

/**
 * 1 つの組:組の名前のボタン（組の印・名前・縮めたときの合計）と、状態ごとのチップのボタン（0 のものは出さない。入れ子にしない）。
 * 縮めたときに隠れる状態の名前・数の内訳と組の名前は、乗せたときの説明（data-tip）と読み上げ（aria-label）に出す
 */
function StateScopeGroup({
  anchor,
  scope,
  mark,
  counts,
  runningChats,
  openTab,
  onPress,
}: {
  /** 一覧の位置の基準（この組から一覧を開いているときだけ） */
  anchor: RefObject<HTMLDivElement | null> | undefined;
  scope: ActiveScope;
  /** 組の印のプロジェクト（null = すべてのプロジェクトの印） */
  mark: Project | null;
  counts: StateCounts;
  /** 作業中のチップの印に、作業中のまま未読の緑の点を重ねるか決めるチャット */
  runningChats: readonly Chat[];
  /** 開いている見た目にするタブ（pressedTab。なければ null） */
  openTab: ScopeTab | null;
  onPress: (tab: ScopeTab) => void;
}) {
  const { name, place } = ACTIVE_SCOPE_LABELS[scope];
  const summary = scopeSummary(scope, counts);
  const urgent = urgentState(counts);
  return (
    <div ref={anchor} role="group" aria-label={`${place}の状態ごとのチャット`} className="state-scope-group" data-scope={scope}>
      <button type="button" className="state-scope-name link-button" data-tab="any" aria-haspopup="dialog" aria-expanded={openTab === "any"} aria-label={`${summary}。全部を開く`} data-tip={`${summary}（押すと全部を開く）`} onClick={() => onPress("any")}>
        <ProjectMark project={mark ?? undefined} className="state-scope-mark" />
        <span className="state-scope-label">{name}</span>
        {urgent && <ToneChip className="state-scope-total" state={COLUMN_LOOKS[urgent].tone} dot label={totalCount(counts)} />}
      </button>
      {ACTIVE_CHAT_STATES.filter((s) => counts[s] > 0).map((s) => {
        const text = `${name}の${COLUMN_LOOKS[s].label} ${counts[s]} 件`;
        return (
          <button key={s} type="button" className="state-scope-chip link-button" data-tab={s} aria-haspopup="dialog" aria-expanded={openTab === s} aria-label={`${text}。開く`} data-tip={text} onClick={() => onPress(s)}>
            <ToneChip state={COLUMN_LOOKS[s].tone} icon={bucketMark({ column: s }, s === "running" ? runningChats : [])} label={COLUMN_LOOKS[s].label} count={counts[s]} />
          </button>
        );
      })}
    </div>
  );
}
