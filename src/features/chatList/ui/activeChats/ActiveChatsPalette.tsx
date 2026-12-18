import { Activity } from "lucide-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import { DRAFT_LOOK } from "@shared/chat/stateLooks";
import { useChatStates } from "@/features/chat/ui";
import { useRovingList } from "@/foundation/ui/kit/list/useRovingList";
import { PaletteDialog, paletteFilterKey, usePaletteDialog } from "@/foundation/ui/kit/floating/PaletteDialog";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { draftTitleOf } from "@/features/composer/ui";
import { ToneChip } from "@/foundation/ui/kit/ToneChip";
import { PaletteProjectMark } from "@/features/chatList/ui/PaletteChatParts";
import { hiddenItemsOf, toggleHiddenItem } from "@/foundation/ui/lib/hiddenItems";
import { paletteSettings } from "@/features/palette/ui";
import { useActiveChatsGrouping } from "@/features/chatList/ui/ActiveChatsGroupingControls";
import { cycleProjectFilter, PaletteProjectFilter, type ProjectFilterValue } from "./PaletteProjectFilter";
import { ACTIVE_LOOKS, PaletteStateFilter } from "./PaletteStateFilter";
import { ACTIVE_STATES, activeChatGroups, type ActiveDraft, type ActiveItem, type ActiveState } from "./activeChatGroups";
import { ACTIVE_CHAT_STATES } from "./activeChatsView";
import { ActiveChatsList } from "./ActiveChatsList";
import { ActiveChatsGroupingSwitch } from "./ActiveChatsGroupingSwitch";
import { useActiveChatsList } from "./useActiveChatsList";
import { useAllProjectChats } from "./useAllWaiting";
import { useProjects, useVisibleProjects, TagFilterNotice } from "@/features/projects/ui";

/**
 * ⌘⇧A: 作業中・回答待ち・未読・失敗のチャットを、すべてのプロジェクトから並べる状態ごとの一覧（ActiveChatsList の置き方の 1 つ。⌘K と同じ形。
 * 子チャットも並べ、押すと設定の開き方で開く）。
 * 送る前の新しいチャット（下書き。サイドバー・ボードの「下書き」と同じもの）も、いちばん上の「下書き」のまとまりに並べる（まとめ方によらない）。
 * 名前・プロジェクト名で絞り込め、↑↓・Enter で開く（下書き → チャットの順）。開いている間もチャットの状態の変化に追いつく。
 * 入力欄の下の行で、プロジェクトでも絞り込める（すべて / プロジェクトごと。Tab / Shift+Tab でも切り替え。⌘⇧A で開くたびに「すべて」から。
 * プロジェクトのボタン・右クリックから開いたときは initialProject で絞り込んだところから）。
 * アーカイブ済みのプロジェクトのチャットは、行の右端の切り替えで出す（初めは隠す。覚えておく）。
 * その下の行で、並べる状態（下書き・作業中・回答待ち・未読・失敗）を選べる（いくつでも。1 つは残す。覚えておく。PaletteStateFilter）。
 * その行の右端で、まとめ方（まとめない / プロジェクト別 / タスク別。設定と同じ 1 つの値）を替えられる。
 * 未読だけを選んでいるときは、下に「N 件を既読にする」。
 * 下書きとその開き方は、下書きのタブを持つ chatPanel が渡す（ActiveChatsDialog）
 */
export function ActiveChatsPalette<D extends ActiveDraft>({
  initialProject,
  drafts,
  openDraft,
  onClose,
}: {
  initialProject?: number;
  drafts: readonly D[];
  openDraft: (draft: D) => void;
  onClose: () => void;
}) {
  const { projectName } = useProjects();
  // 出すプロジェクト: サイドバーと同じく、しまったものを除いた並び（サイドバーの「タグ」で絞り込んでいれば、合うものだけ）。
  // アーカイブ済みのプロジェクトは、行の右端の切り替えで出したときだけ後ろに足す
  const { visible, archived, tagFilter } = useVisibleProjects();
  const { pending } = useChatStates();
  const [query, setQuery] = useState("");
  // 出せるプロジェクトのチャット（子チャットも入れる。開いている間も、状態の変化・削除に追いつく。要対応の数と同じ範囲）
  const chats = useAllProjectChats();
  const modal = usePaletteDialog();
  const [project, setProject] = useState<ProjectFilterValue>(initialProject ?? "all");
  const [showArchived, setShowArchived] = useSetting(paletteSettings.activeShowArchivedProjects);
  // 並べる状態（隠したものだけを覚える。すべて隠した値が残っていても、すべて出す）
  const [hiddenStates, setHiddenStates] = useSetting(paletteSettings.activeHiddenStates);
  const [grouping, setGrouping] = useActiveChatsGrouping();
  const hidden = hiddenItemsOf(ACTIVE_STATES, hiddenStates);
  const shownStates = new Set<ActiveState>(hidden.size === ACTIVE_STATES.length ? ACTIVE_STATES : ACTIVE_STATES.filter((s) => !hidden.has(s)));
  const toggleState = (state: ActiveState) => {
    // 最後の 1 つは外さない
    if (shownStates.has(state) && shownStates.size === 1) return;
    setHiddenStates(toggleHiddenItem(ACTIVE_STATES, hiddenStates, state));
  };

  const view = activeChatGroups({
    chats,
    drafts,
    query,
    projects: showArchived ? [...visible, ...archived] : visible,
    projectName,
    project,
    shownStates,
    pending,
    grouping,
  });
  const { items, total, options, selected, stateCounts } = view;
  const archivedCount = archived.length;
  const list = useActiveChatsList({ sections: view.sections, states: new Set(ACTIVE_CHAT_STATES.filter((s) => shownStates.has(s))), close: modal.close });

  function go(item: ActiveItem<D> | undefined) {
    if (!item) return;
    if (item.kind === "chat") return list.openRow(item.chat);
    modal.close();
    openDraft(item.draft);
  }
  const nav = useRovingList({ mode: "activeDescendant", keys: items, onPick: go });
  // 選ぶ行を先頭へ戻す（打った言葉・プロジェクトの絞り込み・アーカイブ済みを出すか・並べる状態・まとめ方を変えたとき）。
  // 並べる状態は中身で比べる（Set は描くたびに作り直すので、そのまま比べると ↑↓・ポインタで選んだ行もすぐ先頭へ戻る）
  const shownKey = [...shownStates].join(",");
  useEffect(() => nav.setIndex(0), [query, selected, showArchived, shownKey, view.grouping]);
  // 入力欄の絞り込みのキー（paletteFilterKeys。既定は Tab / ⇧Tab）でプロジェクトの絞り込みを順に切り替える（ほかのキーは候補の一覧のキー）
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => paletteFilterKey(e, (step) => setProject(cycleProjectFilter(selected, options, step)));
  // チャットの行の ↑↓ の位置（下書きの後ろ）
  const indexOf = new Map(items.flatMap((item, i) => (item.kind === "chat" ? [[item.chat.id, i] as const] : [])));
  const current = items[nav.index];
  const empty = query.trim() ? "見つかりません" : shownStates.size < ACTIVE_STATES.length && total === 0 ? "選んだ状態のチャットはありません（上の行で状態を足せます）" : selected !== "all" ? "このプロジェクトに作業中・待ちのチャットはありません" : tagFilter.active ? "タグで絞り込んだプロジェクトに、作業中・待ちのチャットはありません" : "作業中・待ちのチャットはありません";

  return (
    <ActiveChatsList
      list={list}
      sections={view.sections}
      look={{ showProject: selected === "all", optionOf: (chat) => nav.optionProps(indexOf.get(chat.id) ?? -1), activeId: current?.kind === "chat" ? current.chat.id : null }}
      frame={({ body, footer }) => (
        <PaletteDialog
          className="active-chats-list"
          modal={modal}
          nav={nav}
          label="作業中・待ちのチャット"
          icon={<Activity size={16} className="muted" aria-hidden />}
          input={{
            value: query,
            onChange: setQuery,
            placeholder: `${ACTIVE_STATES.filter((s) => shownStates.has(s))
              .map((s) => ACTIVE_LOOKS[s].label)
              .join("・")}のチャットを絞り込む`,
            label: "作業中・待ちのチャットを絞り込む",
            onKeyDown,
          }}
          inputAfter={<TagFilterNotice filter={tagFilter} />}
          onClose={onClose}
          bars={
            <>
              <PaletteProjectFilter
                value={selected}
                total={total}
                options={options}
                onChange={setProject}
                archivedCount={archivedCount}
                showArchived={showArchived}
                onToggleArchived={() => setShowArchived(!showArchived)}
              />
              <PaletteStateFilter
                shown={shownStates}
                counts={stateCounts}
                onToggle={toggleState}
                end={<ActiveChatsGroupingSwitch grouping={grouping} onChange={setGrouping} projectEnabled={selected === "all"} />}
              />
            </>
          }
          footer={footer}
        >
          {items.length === 0 && <li className="palette-empty">{empty}</li>}
          {view.drafts.length > 0 && (
            <>
              <li className="palette-group" role="presentation">
                <ToneChip state={DRAFT_LOOK.tone} dot label={DRAFT_LOOK.label} count={view.drafts.length} />
              </li>
              {view.drafts.map((draft) => {
                const i = items.findIndex((item) => item.kind === "draft" && item.draft === draft);
                return (
                  <li key={`draft:${draft.panel}:${draft.key}`} role="option" {...nav.optionProps(i)}>
                    <button className={`palette-item ${i === nav.index ? "active" : ""}`} onClick={() => go(items[i])}>
                      {/* 状態の印の場所をそろえる（下書きは AI が何もしていないので印なし） */}
                      <span className="status-slot" aria-hidden />
                      <span className="palette-label">{draftTitleOf(draft)}</span>
                      {/* 「下書き」のまとまりの見出しの下に並ぶので、プロジェクト名だけを添える */}
                      <span className="palette-hint">
                        <PaletteProjectMark projectId={draft.projectId} />
                        <span className="palette-hint-text">{projectName(draft.projectId)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
              {/* まとめないときは見出しがないので、下書きとチャットの間に見出しを置く */}
              {view.sections[0]?.kind === "all" && (
                <li className="palette-group" role="presentation">
                  チャット
                </li>
              )}
            </>
          )}
          {body}
        </PaletteDialog>
      )}
    />
  );
}
