import "./SearchView.css";
import { CaseUpper, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Ellipsis, EyeOff, ListX, ReplaceAll } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { keyHints, matchKeyOf, useCommandKeys, withKey } from "@/foundation/ui/commands";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { FindOptionButtons, handleFindOptionKey } from "@/foundation/ui/kit/FindOptionButtons";
import { IconButton, RefreshButton } from "@/foundation/ui/kit/IconButton";
import { ListHideButton } from "@/foundation/ui/kit/ListRail";
import { codeSearchFocus } from "./codeSearchFocus";
import { filesKeys } from "./keys";
import { SearchResults } from "./SearchResults";
import { resultCounts } from "./searchHits";
import type { ProjectSearchController } from "./useProjectSearch";
import type { SearchReplaceController } from "./useSearchReplace";

const NONE: ReadonlySet<string> = new Set();

interface Props {
  search: ProjectSearchController;
  /** 作業場所のフォルダ（絶対パス。結果の右クリック） */
  root: string;
  replacer: SearchReplaceController;
  /** 選んでいる結果（ファイルと行） */
  selected?: { path: string; line?: number };
  onSelect: (path: string, line: number, newTab?: boolean) => void;
  /** 左の一覧を隠す（見出しの右端のボタン） */
  onHideList: () => void;
}

/** オン・オフの切り替えのアイコンのボタン（入力欄の右） */
function Toggle({ icon, label, on, onClick }: { icon: typeof CaseUpper; label: string; on: boolean; onClick: () => void }) {
  return <IconButton icon={icon} label={label} iconSize={15} className="code-search-toggle" active={on} aria-pressed={on} onClick={onClick} />;
}

/**
 * 「検索」の画面（VS Code と同じ）。検索の欄（大文字と小文字の区別・単語単位・正規表現 = ほかの検索の欄と同じ FindOptionButtons。
 * もう一度探す・履歴をたどるキーは filesKeys の searchRerun・searchOlder・searchNewer）、▸ で開く置換の欄
 * （大文字と小文字を保持・すべて置換。すべて置換のキー filesKeys.searchReplaceAll でも）、… で開く詳細（含める・除外するファイル。除外設定と .gitignore を使うかの切り替え）。
 * 見出しに、探し直す・すべて閉じる / 開く・結果を消す。結果（SearchResults）の行を選ぶと、そのファイルのその行を右に出す。
 * ⌘⇧F（VS Code と同じ）で、このタブへ移って検索の欄にピントを置き、書いてある文を選ぶ（codeSearchFocus.ts）
 */
export function SearchView({ search, root, replacer, selected, onSelect, onHideList }: Props) {
  const { result } = search;
  const counts = resultCounts(search.files);
  // 閉じているファイル（探し直したら、すべて開いた状態に戻す）
  const [collapsedOf, setCollapsedOf] = useState<{ of: typeof result; paths: ReadonlySet<string> }>({ of: result, paths: NONE });
  const collapsed = collapsedOf.of === result ? collapsedOf.paths : NONE;
  const setCollapsed = (paths: ReadonlySet<string>) => setCollapsedOf({ of: result, paths });
  const allCollapsed = search.files.length > 0 && search.files.every((f) => collapsed.has(f.path));
  const canReplace = !!result && counts.lines > 0 && !replacer.busy;
  // ⌘⇧F: 検索の欄にピントを置いて、書いてある文を選ぶ（開いていれば知らせで、タブを移った直後は描いたときに）
  const queryRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focusQuery = () => {
      if (!codeSearchFocus.take()) return;
      queryRef.current?.focus();
      queryRef.current?.select();
    };
    focusQuery();
    return codeSearchFocus.subscribe(focusQuery);
  }, []);

  // 入力欄の読み上げの名前に添えるキー（キーのないものは省く。ボタンは command で説明と読み上げに添える）
  const olderKey = useCommandKeys(filesKeys.searchOlder);
  const newerKey = useCommandKeys(filesKeys.searchNewer);
  const historyKeys = [olderKey, newerKey].filter(Boolean).join(" / ");
  const replaceAllKey = useCommandKeys(filesKeys.searchReplaceAll);

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    // 探し方の切り替えのキーを先に見る（変換中のキーはどれにも合わない）
    if (handleFindOptionKey(e, search.toggleFind)) return;
    if (matchKeyOf(e, filesKeys.searchRerun)) search.rerun();
    // 履歴をたどれなければ、ふつうのカーソルの動きに任せる
    else if (matchKeyOf(e, filesKeys.searchOlder) && search.stepHistory(true)) e.preventDefault();
    else if (matchKeyOf(e, filesKeys.searchNewer) && search.stepHistory(false)) e.preventDefault();
  };

  return (
    <>
      <header className="changes-head bar">
        <span className="changes-branch">検索</span>
        <span className="spacer" />
        <RefreshButton label="もう一度探す" busy={search.loading} disabled={!search.query} onClick={search.rerun} />
        <IconButton
          icon={allCollapsed ? ChevronsUpDown : ChevronsDownUp}
          iconSize={14}
          label={allCollapsed ? "すべて開く" : "すべて閉じる"}
          disabled={search.files.length === 0}
          onClick={() => setCollapsed(allCollapsed ? NONE : new Set(search.files.map((f) => f.path)))}
        />
        <IconButton icon={ListX} iconSize={14} label="検索の結果を消す" disabled={!search.query} onClick={search.clear} />
        <ListHideButton size={14} label="検索を隠す" onHide={onHideList} />
      </header>
      <div className="code-search-form">
        <IconButton
          icon={search.showReplace ? ChevronDown : ChevronRight}
          iconSize={14}
          label={search.showReplace ? "置換を隠す" : "置換を表示"}
          className="code-search-replace-toggle"
          aria-expanded={search.showReplace}
          onClick={() => search.setShowReplace(!search.showReplace)}
        />
        <div className="code-search-fields">
          <div className="code-search-box">
            <input
              ref={queryRef}
              type="text"
              className="code-search-input"
              placeholder="検索"
              aria-label={withKey("ファイルの中を検索", keyHints([[historyKeys, "履歴"]]))}
              autoFocus
              value={search.query}
              onChange={(e) => search.setQuery(e.target.value)}
              onKeyDown={onSearchKey}
            />
            <FindOptionButtons options={search.findOptions} onToggle={search.toggleFind} />
          </div>
          {search.showReplace && (
            <div className="code-search-box">
              <input
                type="text"
                className="code-search-input"
                placeholder="置換"
                aria-label={withKey("置換する文字", keyHints([[replaceAllKey, "すべて置換"]]))}
                value={search.replace}
                onChange={(e) => search.setReplace(e.target.value)}
                onKeyDown={(e) => {
                  if (canReplace && matchKeyOf(e, filesKeys.searchReplaceAll)) replacer.replaceAll();
                }}
              />
              <Toggle icon={CaseUpper} label="大文字と小文字を保持する（FOO → BAR・Foo → Bar）" on={search.preserveCase} onClick={() => search.setPreserveCase(!search.preserveCase)} />
              <IconButton icon={ReplaceAll} iconSize={15} label="すべて置換" command={filesKeys.searchReplaceAll} className="code-search-toggle" disabled={!canReplace} onClick={replacer.replaceAll} />
            </div>
          )}
        </div>
      </div>
      <div className="code-search-details-toggle">
        <IconButton
          icon={Ellipsis}
          iconSize={14}
          label="検索の詳細を切り替える（含める・除外するファイル）"
          active={search.showDetails}
          aria-expanded={search.showDetails}
          onClick={() => search.setShowDetails(!search.showDetails)}
        />
      </div>
      {search.showDetails && (
        <div className="code-search-details">
          <label className="code-search-label">
            含めるファイル
            <span className="code-search-box">
              <input type="text" className="code-search-input" placeholder="例: *.ts, ./src/editor/" value={search.include} onChange={(e) => search.setInclude(e.target.value)} />
            </span>
          </label>
          <label className="code-search-label">
            除外するファイル
            <span className="code-search-box">
              <input type="text" className="code-search-input" placeholder="例: *.test.ts, dist/" value={search.exclude} onChange={(e) => search.setExclude(e.target.value)} />
              <Toggle
                icon={EyeOff}
                label="除外設定と .gitignore を使う（オフにすると、無視しているファイルも探す）"
                on={search.options.use_ignore}
                onClick={search.toggleIgnore}
              />
            </span>
          </label>
        </div>
      )}
      {/* 見出しと探す欄は残し、結果だけを流す */}
      <div className="changes-scroll">
        <ErrorText message={search.error} className="code-search-message" />
        {replacer.last && (
          <p className="muted small code-search-message code-search-replaced" role="status">
            {replacer.last.message}
            {replacer.last.undo && (
              <button type="button" className="link-button" disabled={replacer.busy} onClick={replacer.undo}>
                元に戻す
              </button>
            )}
          </p>
        )}
        {result && search.query && (
          <p className="muted small code-search-message">
            {counts.lines === 0
              ? result.value.total === 0
                ? "見つかりませんでした。"
                : "すべて結果から外しました。"
              : `${counts.files} 個のファイルで ${counts.lines} 件${result.value.truncated ? "（多いため、途中までを表示しています）" : ""}`}
          </p>
        )}
        {search.query && result && (
          <SearchResults
            search={search}
            root={root}
            replacer={replacer}
            collapsed={collapsed}
            onToggleFile={(path) => {
              const next = new Set(collapsed);
              if (!next.delete(path)) next.add(path);
              setCollapsed(next);
            }}
            selected={selected}
            onSelect={onSelect}
          />
        )}
      </div>
    </>
  );
}
