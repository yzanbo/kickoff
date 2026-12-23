import { groupSlots, slotLabel } from "@shared/projects/groups";
import { PROJECT_GROUP_ITEM_NAME } from "@shared/projects/settingsNames";
import { Field } from "@/foundation/ui/kit/Field";
import { createProjectGroup } from "./groupActions";
import { useProjectGroups } from "./store";

/** 「グループ」の欄（プロジェクトの設定と「新しいプロジェクト」で共通）。サイドバーの見出しの順に並べて 1 つ選ぶ。新しいグループもここから作れる（作ったらそれを選ぶ） */
export function ProjectGroupField({ value, onChange }: { value: number | null; onChange: (groupId: number | null) => void }) {
  const { layout } = useProjectGroups();
  // もうないグループ（選んでいる間に消された）は、入れていないものとして見せる
  const shown = layout.groups.find((g) => g.id === value) ?? null;
  const create = async () => {
    const group = await createProjectGroup();
    if (group) onChange(group.id);
  };
  return (
    <Field as="div" label={PROJECT_GROUP_ITEM_NAME.label} help="サイドバーと全プロジェクトのボードで、プロジェクトをまとめる見出しです。1 つのグループに入れられます。">
      <div className="input-row">
        <select aria-label={PROJECT_GROUP_ITEM_NAME.label} value={shown?.id ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}>
          {groupSlots(layout).map((slot) => (
            <option key={slot?.id ?? "none"} value={slot?.id ?? ""}>
              {slotLabel(slot)}
            </option>
          ))}
        </select>
        <button type="button" className="btn" onClick={() => void create()}>
          新しいグループ…
        </button>
      </div>
    </Field>
  );
}
