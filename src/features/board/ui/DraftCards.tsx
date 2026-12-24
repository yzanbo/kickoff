import { SquarePen } from "lucide-react";
import { cx } from "@/foundation/ui/lib/cx";
import { useProjects, ProjectChip } from "@/features/projects/ui";
import { itemProps } from "@/features/chatList/ui";
import { openDraft, useDraftMenu, useDraftSelected, type PlacedDraft } from "@/features/chatPanel/ui";
import { NEW_CHAT_TITLE } from "@/features/chat/ui";

/**
 * 列・グループに出す、送る前の新しいチャット（パネル・チャット欄で入力中）の下書き（押すとその欄で開き、その画面で見ているものなら選択中に見せる。
 * 欄が画面になければ、その画面へ移ってから開く）。showProject: プロジェクトのバッジを付ける（いくつかのプロジェクトの下書きが並ぶ全プロジェクトのボード）
 */
export function DraftCards({ drafts, showProject = false }: { drafts: readonly PlacedDraft[]; showProject?: boolean }) {
  const { projectName } = useProjects();
  return drafts.map((d) => <DraftCard key={`${d.panel}:${d.key}`} draft={d} project={showProject ? { id: d.projectId, name: projectName(d.projectId) } : undefined} />);
}

/**
 * 下書きのカード。名前（付けていなければ、書いている途中の文があれば「書きかけ」）と、書いている途中の文の初めの数行を出す。
 * 押す・Space でそのタブを表示し、Enter で名前を変え、右クリックはチャットのカードと同じ並びのメニュー（useDraftMenu。名前の変更はカードの名前を入力欄にする）
 */
export function DraftCard({
  draft,
  project,
}: {
  draft: PlacedDraft;
  /** どのプロジェクトの下書きか（全プロジェクトのボードだけ） */
  project?: { id: number; name: string };
}) {
  const written = draft.text.trim();
  const { open: openMenu, rename, nameInput, item, menu } = useDraftMenu(draft);
  const selected = useDraftSelected(draft);
  const title = draft.title ?? (written ? "書きかけ" : NEW_CHAT_TITLE);
  const head = (
    <span className="draft-card-head">
      <SquarePen size={13} aria-hidden />
      {nameInput ?? title}
      {project && <ProjectChip id={project.id} name={project.name} />}
    </span>
  );
  return (
    <>
      {nameInput ? (
        // 名前を変えている間は押しても開かない（入力欄の文字を選べるように）
        <div className={cx("draft-card", selected && "selected")}>
          {head}
          {written && <span className="draft-card-text">{written}</span>}
        </div>
      ) : (
        <button
          ref={item}
          type="button"
          className={cx("draft-card", selected && "selected")}
          title={project ? `プロジェクト「${project.name}」で入力中の新しいチャット（押すと開きます。右クリックで名前の変更・削除など）` : "右側で入力中の新しいチャット（右クリックで名前の変更・削除など）"}
          {...itemProps({ open: () => openDraft(draft), rename })}
          onContextMenu={openMenu}
        >
          {head}
          {written && <span className="draft-card-text">{written}</span>}
        </button>
      )}
      {menu}
    </>
  );
}
