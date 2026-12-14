// 設定の「ショートカット」の節: キーの登録の一覧を 13 のまとまりで並べ、名前・キーで絞り込み、行ごとにキーを変える・足す・外す・既定に戻す（変えたあとの知らせは行の下）。
// 変えたキーの書き出し・読み込み（ほかの Mac・もう一方の Kickoff へ写す）は useShortcutFile。いちばん下に、エディタの専用のキーを畳んで載せる（EditorKeyGroups）
import "./ShortcutSettings.css";
import { useEffect, useRef, useState } from "react";
import { commands, resetAllKeys, useKeyOverrides } from "@/foundation/ui/commands";
import { useAppSettings } from "@/foundation/ui/settings/appSettings";
import { confirm } from "@/foundation/ui/kit/ask";
import { Highlight } from "@/foundation/ui/kit/Highlight";
import { revealElement } from "@/foundation/ui/kit/reveal";
import { tipProps } from "@/foundation/ui/kit/HoverTip";
import type { ShortcutSearchTarget } from "@shared/settings/shortcutQuery";
import { globalKeyRows, type SettingsPartProps } from "@/features/settings/ui/points";
import { SettingsMark } from "@/features/settings/ui/SettingsItems";
import { EditorKeyGroups, useEditorKeyLists } from "./EditorKeyGroups";
import { editorKeyRowsOf } from "./editorKeysModel";
import { ShortcutRow } from "./ShortcutRow";
import { ShortcutSearch } from "./ShortcutSearch";
import { GlobalKeyGroup } from "./GlobalKeyGroup";
import { allShortcutGroups, filterShortcutGroups, globalKeyGroup } from "./shortcutsModel";
import { useShortcutFile } from "./useShortcutFile";
import { EDITOR_KEYS_ITEM_NAME, SHORTCUT_EXPORT_ITEM_NAME, SHORTCUT_IMPORT_ITEM_NAME, SHORTCUT_RESET_ALL_ITEM_NAME, SHORTCUT_SEARCH_ITEM_NAME } from "@shared/settings/settingsNames";

/** 合うものがないときの探し方の例（探す対象ごと） */
const EMPTY_HINTS: Record<ShortcutSearchTarget, string> = {
  all: "名前（「送る」など）か、キー（「⌘K」「cmd+shift+u」など）で探せます。",
  name: "名前・効く場所（「送る」「チャット欄」など）で探しています。キーで探すときは「すべて」か「キー」を選んでください。",
  key: "キー（「⌘K」「cmd+shift+u」など）で探しています。名前で探すときは「すべて」か「名前」を選んでください。",
};

/** 変えたあとの知らせ（行の操作の id → その行の知らせ。付け替えたら付け替え元の行にも。次に変えるまで、その行の下に出す） */
type Notices = Readonly<Record<string, readonly string[]>>;

/** 送った行を光らせる地の色（アクセントの色を薄く。消えるまでの時間） */

export function ShortcutSettings({ focus }: SettingsPartProps) {
  const overrides = useKeyOverrides();
  const [query, setQuery] = useState("");
  // 探す対象は覚えない（検索語と同じく開くたびに「すべて」。前に絞ったのを忘れて「出ない」と迷わないように）
  const [target, setTarget] = useState<ShortcutSearchTarget>("all");
  const [notices, setNotices] = useState<Notices>({});
  // 送って光らせる行（n は押した回数。同じ行を続けて送っても光らせ直す）。外から行を指して開いたとき（⌘K の「キーを付ける」）は、初めからその行
  const [flash, setFlash] = useState<{ id: string; n: number } | null>(focus ? { id: focus, n: 1 } : null);
  const sectionRef = useRef<HTMLElement>(null);
  const entries = commands.items();
  const all = allShortcutGroups(entries, overrides);
  const editorKeys = useEditorKeyLists();
  const groups = filterShortcutGroups(all, query, target);
  // ほかのアプリの上でも効くキー（値はアプリの設定。キーの登録の一覧の外なので、まとまりの下に別に並べる）
  const global = globalKeyGroup(globalKeyRows.items(), useAppSettings().data ?? null, query, target);
  // 既定から変えている操作の数（どの項目も、どれか 1 つのまとまりにちょうど 1 回並ぶ）
  const changed = all.reduce((count, group) => count + group.rows.filter((row) => row.changed).length, 0);
  // hook が返す ref（input）は分けて受ける（まとめた値を描く中で読むと、React Compiler が ref を読むとみなして最適化をやめる）
  const { input, result, exportFile, openPicker, importFile, undo } = useShortcutFile(overrides, () => setNotices({}));
  // 行に渡す関数は 1 つにする（行が同じなら描き直しを省けるように）。空の知らせの行は落とす
  const showNotices = (next: Notices) => setNotices(Object.fromEntries(Object.entries(next).filter(([, lines]) => lines.length > 0)));
  // 付け替え元の行へ送る: 絞り込みで隠れていれば絞り込みをやめてから（描いたあとに送る）
  const showRow = (id: string) => {
    if (!groups.some((group) => group.rows.some(({ row }) => row.entry.id === id))) setQuery("");
    setFlash((prev) => ({ id, n: (prev?.n ?? 0) + 1 }));
  };
  useEffect(() => {
    if (flash === null) return;
    const row = sectionRef.current?.querySelector(`[data-shortcut-row="${CSS.escape(flash.id)}"]`);
    if (row) revealElement(row);
  }, [flash]);

  const resetAll = async () => {
    const ok = await confirm({
      title: "すべてのキーを既定に戻しますか？",
      message: `変えた ${changed} つの操作のキーを、Kickoff の既定のキーに戻します。`,
      confirmLabel: "既定に戻す",
      danger: true,
    });
    if (!ok) return;
    resetAllKeys();
    setNotices({});
  };

  return (
    <section ref={sectionRef} className="section">
      {/* 書き出し・読み込みはめったに使わないので見出しの行に置き、下へ送っても残る検索の行は検索欄に幅を回す */}
      <div className="shortcut-settings-head">
        <h2>ショートカット</h2>
        <SettingsMark id={SHORTCUT_EXPORT_ITEM_NAME.id}>
          <button type="button" className="btn" {...tipProps("既定から変えたキーを JSON のファイルに書き出す（ほかの Mac・もう一方の Kickoff で読み込めます）")} onClick={exportFile}>
            {SHORTCUT_EXPORT_ITEM_NAME.label}
          </button>
        </SettingsMark>
        <SettingsMark id={SHORTCUT_IMPORT_ITEM_NAME.id}>
          <button type="button" className="btn" {...tipProps("書き出したファイルのキーで置き換える（変わるキーを確かめてから）")} onClick={openPicker}>
            {SHORTCUT_IMPORT_ITEM_NAME.label}
          </button>
        </SettingsMark>
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => void importFile(e.target.files?.[0])} />
      </div>
      <p className="muted small">
        行の右のキーを押してから新しいキーを押すと、そのキーに変わります。＋ で同じ操作にキーを足せます。「どこでも」のキーは Kickoff のどこでも、ほかはバッジの場所の中だけで効きます。
      </p>
      <div className="shortcut-settings-bar">
        <SettingsMark id={SHORTCUT_SEARCH_ITEM_NAME.id}>
          <ShortcutSearch value={query} onChange={setQuery} target={target} onTargetChange={setTarget} />
        </SettingsMark>
        <SettingsMark id={SHORTCUT_RESET_ALL_ITEM_NAME.id}>
          <button type="button" className="btn" disabled={changed === 0} onClick={() => void resetAll()}>
            {SHORTCUT_RESET_ALL_ITEM_NAME.label}
          </button>
        </SettingsMark>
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
        {Object.values(notices).flat().join("。") || result}
      </p>
      {groups.length === 0 && !global && !(editorKeys ?? []).some((item) => editorKeyRowsOf(item, entries, overrides, query, target).length > 0) && <p className="empty-note">「{query}」に合うショートカットはありません。{EMPTY_HINTS[target]}</p>}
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
                notice={notices[row.entry.id] ?? null}
                onNotice={showNotices}
                onShowRow={showRow}
                editorKeys={editorKeys}
              />
            ))}
          </ul>
        </section>
      ))}
      {global && <GlobalKeyGroup group={global} />}
      <SettingsMark id={EDITOR_KEYS_ITEM_NAME.id}>
        <EditorKeyGroups loaded={editorKeys} entries={entries} overrides={overrides} query={query} target={target} />
      </SettingsMark>
    </section>
  );
}
