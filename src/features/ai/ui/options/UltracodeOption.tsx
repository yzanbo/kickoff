import "./UltracodeOption.css";
import type { UltracodeAvailability } from "@shared/ai/types";
import type { UltracodeSupport } from "@shared/ai/ultracode";
import type { WorkflowSize } from "@shared/settings/types";
import { providersApi } from "@/features/ai/ui/api/providers";
import { CheckField } from "@/foundation/ui/kit/Field";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { modelPlaceKey, modelPlaceOf, type ModelPlace } from "./modelPlace";
import { ultracodeViewOf, WORKFLOW_SIZE_OPTIONS, workflowSizeHint } from "./ultracodeModel";

const DESCRIPTION = "大きな作業を、複数のサブエージェントに分けて進めます。使用枠の減りが早くなります";

/** 使えるかを聞き直すまでの間（短くして、設定を直したら、欄を開き直せばオンにできるようにする。使えるときの答えはコアが数分とっておく） */
const AVAILABILITY_MAX_AGE_MS = 5_000;

/** ultracode を使えるか（プロジェクト・モデル・作業場所ごと） */
const availabilities = createKeyedStore<string, UltracodeAvailability>({
  load: (key) => providersApi.ultracode(modelPlaceOf(key)),
  maxAge: AVAILABILITY_MAX_AGE_MS,
});

/**
 * ultracode の切り替えと、オンのときの規模の欄。look: menu = チャット欄の「推論の深さ」のメニューの中 / field = フォームの中。
 * 使えないときも消さず、押せない形で理由を出す。ワークフローが無効かを聞くと Claude Code が一瞬起きるので、この部品が画面に出ている間だけ聞く
 */
export function UltracodeOption({
  look,
  support,
  place,
  on,
  size,
  onToggle,
  onSize,
}: {
  look: "menu" | "field";
  support: UltracodeSupport;
  /** ワークフローが無効かを聞く先（プロジェクトが決まっていなければ null） */
  place: ModelPlace | null;
  on: boolean;
  size: WorkflowSize | null;
  onToggle: (on: boolean) => void;
  onSize: (size: WorkflowSize | null) => void;
}) {
  const asked = useKeyedStore(availabilities, place && support === "supported" ? modelPlaceKey(place) : undefined).data;
  const { block, canToggle, showSize } = ultracodeViewOf({ support, on, available: asked?.available ?? null });
  const description = (
    <>
      {block !== null && <span className="ultracode-block">{block}</span>}
      {DESCRIPTION}
    </>
  );
  return (
    <div className="ultracode-option" data-look={look}>
      {look === "menu" ? (
        <MenuItem checked={on} keepOpen disabled={!canToggle} onSelect={() => onToggle(!on)}>
          <span className="menu-item-text">
            <span className="menu-item-label">ultracode</span>
            <span className="menu-item-desc">{description}</span>
          </span>
        </MenuItem>
      ) : (
        <CheckField label="ultracode を使う" checked={on} disabled={!canToggle} help={description} onChange={onToggle} />
      )}
      {showSize && (
        <div className="ultracode-size">
          <span className="ultracode-size-head">規模</span>
          <Segmented label="ワークフローの規模" size="sm" value={size ?? ""} options={WORKFLOW_SIZE_OPTIONS} onChange={(value) => onSize(value || null)} />
          <span className="ultracode-size-hint">{workflowSizeHint(size)}</span>
        </div>
      )}
    </div>
  );
}
