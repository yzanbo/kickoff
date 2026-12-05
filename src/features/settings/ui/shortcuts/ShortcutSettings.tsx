// 設定の「ショートカット」の節: キーの登録の一覧を 13 のまとまりで並べ、名前・キーで絞り込み、行ごとにキーを変える・足す・外す・既定に戻す
import "./ShortcutSettings.css";
import { useState } from "react";
import { commands, resetAllKeys, useKeyOverrides } from "@/foundation/ui/commands";
import { confirm } from "@/foundation/ui/kit/ask";
import { ShortcutRow } from "./ShortcutRow";
import { ShortcutSearch } from "./ShortcutSearch";
import { changedCount, shortcutGroups } from "./shortcutsModel";

export function ShortcutSettings() {
  const overrides = useKeyOverrides();
  const [query, setQuery] = useState("");
  const entries = commands.items();
  const groups = shortcutGroups(entries, overrides, query);
  const changed = changedCount(entries, overrides);

  const resetAll = async () => {
    const ok = await confirm({
      title: "すべてのキーを既定に戻しますか？",
      message: `変えた ${changed} つの操作のキーを、Kickoff の既定のキーに戻します。`,
      confirmLabel: "既定に戻す",
      danger: true,
    });
    if (ok) resetAllKeys();
  };

  return (
    <section className="section">
      <h2>ショートカット</h2>
      <p className="muted small">
        行の右のキーを押してから新しいキーを押すと、そのキーに変わります。＋ で同じ操作にキーを足せます。「どこでも」のキーは Kickoff のどこでも、ほかはバッジの場所の中だけで効きます。
      </p>
      <div className="shortcut-settings-bar">
        <ShortcutSearch value={query} onChange={setQuery} />
        <button type="button" className="btn" disabled={changed === 0} onClick={() => void resetAll()}>
          すべて既定に戻す
        </button>
      </div>
      {groups.length === 0 && <p className="empty-note">「{query}」に合うショートカットはありません。名前（「送る」など）か、キー（「⌘K」「cmd+shift+u」など）で探せます。</p>}
      {groups.map((group) => (
        <section key={group.category} className="shortcut-group" aria-label={group.label}>
          <h3 className="shortcut-group-title">{group.label}</h3>
          <ul className="shortcut-rows">
            {group.rows.map((row) => (
              <ShortcutRow key={row.entry.id} row={row} />
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}
