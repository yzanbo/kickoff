// 設定の「ショートカット」の節: キーの登録の一覧を 13 のまとまりで並べ、名前・キーで絞り込み、行ごとにキーを変える・足す・外す・既定に戻す（変えたあとの知らせは行の下）。
// 変えたキーの書き出し・読み込み（ほかの Mac・もう一方の Kickoff へ写す）は useShortcutFile
import "./ShortcutSettings.css";
import { useState } from "react";
import { commands, resetAllKeys, useKeyOverrides } from "@/foundation/ui/commands";
import { confirm } from "@/foundation/ui/kit/ask";
import { Highlight } from "@/foundation/ui/kit/Highlight";
import { tipProps } from "@/foundation/ui/kit/HoverTip";
import type { ShortcutSearchTarget } from "@shared/settings/shortcutQuery";
import { ShortcutRow } from "./ShortcutRow";
import { ShortcutSearch } from "./ShortcutSearch";
import { allShortcutGroups, filterShortcutGroups } from "./shortcutsModel";
import { useShortcutFile } from "./useShortcutFile";

/** 合うものがないときの探し方の例（探す対象ごと） */
const EMPTY_HINTS: Record<ShortcutSearchTarget, string> = {
  all: "名前（「送る」など）か、キー（「⌘K」「cmd+shift+u」など）で探せます。",
  name: "名前・効く場所（「送る」「チャット欄」など）で探しています。キーで探すときは「すべて」か「キー」を選んでください。",
  key: "キー（「⌘K」「cmd+shift+u」など）で探しています。名前で探すときは「すべて」か「名前」を選んでください。",
};

/** 変えたあとの知らせ（行ごとに 1 つ。次に変えるまで、その行の下に出す） */
interface Notice {
  id: string;
  lines: readonly string[];
}

export function ShortcutSettings() {
  const overrides = useKeyOverrides();
  const [query, setQuery] = useState("");
  // 探す対象は覚えない（検索語と同じく開くたびに「すべて」。前に絞ったのを忘れて「出ない」と迷わないように）
  const [target, setTarget] = useState<ShortcutSearchTarget>("all");
  const [notice, setNotice] = useState<Notice | null>(null);
  const all = allShortcutGroups(commands.items(), overrides);
  const groups = filterShortcutGroups(all, query, target);
  // 既定から変えている操作の数（どの項目も、どれか 1 つのまとまりにちょうど 1 回並ぶ）
  const changed = all.reduce((count, group) => count + group.rows.filter((row) => row.changed).length, 0);
  // hook が返す ref（input）は分けて受ける（まとめた値を描く中で読むと、React Compiler が ref を読むとみなして最適化をやめる）
  const { input, result, exportFile, openPicker, importFile, undo } = useShortcutFile(overrides, () => setNotice(null));
  // 行に渡す知らせの関数は 1 つにする（行が同じなら描き直しを省けるように）
  const showNotice = (id: string, lines: readonly string[]) => setNotice(lines.length > 0 ? { id, lines } : null);

  const resetAll = async () => {
    const ok = await confirm({
      title: "すべてのキーを既定に戻しますか？",
      message: `変えた ${changed} つの操作のキーを、Kickoff の既定のキーに戻します。`,
      confirmLabel: "既定に戻す",
      danger: true,
    });
    if (!ok) return;
    resetAllKeys();
    setNotice(null);
  };

  return (
    <section className="section">
      {/* 書き出し・読み込みはめったに使わないので見出しの行に置き、下へ送っても残る帯は検索欄に幅を回す */}
      <div className="shortcut-settings-head">
        <h2>ショートカット</h2>
        <button type="button" className="btn" {...tipProps("既定から変えたキーを JSON のファイルに書き出す（ほかの Mac・もう一方の Kickoff で読み込めます）")} onClick={exportFile}>
          書き出す…
        </button>
        <button type="button" className="btn" {...tipProps("書き出したファイルのキーで置き換える（変わるキーを確かめてから）")} onClick={openPicker}>
          読み込む…
        </button>
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => void importFile(e.target.files?.[0])} />
      </div>
      <p className="muted small">
        行の右のキーを押してから新しいキーを押すと、そのキーに変わります。＋ で同じ操作にキーを足せます。「どこでも」のキーは Kickoff のどこでも、ほかはバッジの場所の中だけで効きます。
      </p>
      <div className="shortcut-settings-bar">
        <ShortcutSearch value={query} onChange={setQuery} target={target} onTargetChange={setTarget} />
        <button type="button" className="btn" disabled={changed === 0} onClick={() => void resetAll()}>
          すべて既定に戻す
        </button>
      </div>
      {result && (
        <p className="shortcut-import-result">
          {result}
          <button type="button" className="link-button" onClick={undo}>
            元に戻す
          </button>
        </p>
      )}
      {/* 知らせの読み上げ（行の下の知らせ・読み込んだ結果は、出たときに読み上げられるとは限らないので、いつも置くこちらで読む） */}
      <p className="shortcut-announce" role="status">
        {notice?.lines.join("。") ?? result}
      </p>
      {groups.length === 0 && <p className="empty-note">「{query}」に合うショートカットはありません。{EMPTY_HINTS[target]}</p>}
      {groups.map((group) => (
        <section key={group.category} className="shortcut-group" aria-label={group.label}>
          <h3 className="shortcut-group-title">
            <Highlight text={group.label} marks={group.labelMarks} />
          </h3>
          <ul className="shortcut-rows">
            {group.rows.map(({ row, found }) => (
              <ShortcutRow
                key={row.entry.id}
                row={row}
                found={found}
                overrides={overrides}
                notice={notice?.id === row.entry.id ? notice.lines : null}
                onNotice={showNotice}
              />
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}
