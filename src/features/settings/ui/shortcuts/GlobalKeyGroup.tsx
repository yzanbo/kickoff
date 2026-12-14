// ショートカットの一覧の「ほかのアプリの上でも効くキー」のまとまり: 持ち主の機能が入れた行（globalKeyRows）を、一覧の行と同じ見た目で並べる。
// キーの欄は持ち主の部品（値はアプリの設定。一覧と設定の欄が同じ値を読み書きする）
import { Highlight } from "@/foundation/ui/kit/Highlight";
import type { GlobalKeyRowDef } from "@/features/settings/ui/points";
import { WhereBadge } from "./ShortcutTags";
import { GLOBAL_KEYS_LABEL, GLOBAL_KEYS_WHERE, type GlobalKeyGroupView } from "./shortcutsModel";

export function GlobalKeyGroup({ group }: { group: GlobalKeyGroupView<GlobalKeyRowDef> }) {
  return (
    <section className="shortcut-group" aria-label={GLOBAL_KEYS_LABEL}>
      <h3 className="shortcut-group-title">
        <Highlight text={GLOBAL_KEYS_LABEL} marks={group.labelMarks} />
      </h3>
      <ul className="shortcut-rows">
        {group.rows.map(({ def, found }) => (
          <li key={def.id} className="shortcut-row" data-shortcut-row={def.id}>
            <span className="shortcut-row-name">
              <span className="shortcut-row-title">
                <Highlight text={def.title} marks={found?.title ?? []} />
              </span>
              <WhereBadge where={GLOBAL_KEYS_WHERE} marks={found?.where} />
            </span>
            <span className="shortcut-row-keys">
              <def.Keys />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
