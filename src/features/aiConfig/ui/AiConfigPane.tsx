// ツールパネルの「AI の設定」タブの本体（左の一覧＋右の Monaco 編集・秘密の伏せ字・前の中身・作成と削除）
import "./AiConfigPane.css";
import { Eye, EyeOff, History, Save, Trash2 } from "lucide-react";
import { Suspense } from "react";
import { AI_CONFIG_SCOPE_LABELS } from "@shared/aiConfig/types";
import { CodeEditor, useCodeMenu } from "@/features/files/ui";
import type { ProjectViewContext } from "@/features/projects/ui";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { ListRail } from "@/foundation/ui/kit/ListRail";
import { cx } from "@/foundation/ui/lib/cx";
import { formatFullDateTime } from "@/foundation/ui/lib/time";
import { AiConfigHistoryView } from "./AiConfigHistoryView";
import { AiConfigList } from "./AiConfigList";
import { sharedWithLabel, symlinkLabel } from "./aiConfigModel";
import { quoteMaskedLines } from "./secretMaskModel";
import { storage } from "./storage";
import { useAiConfigPane } from "./useAiConfigPane";
import { useSecretDecorations } from "./useSecretDecorations";

export function AiConfigPane(ctx: ProjectViewContext) {
  const projectId = ctx.project.id;
  const vm = useAiConfigPane(ctx);
  const { paneRef: listPaneRef, ...listSize } = useDragSize({ setting: storage.settings.listWidth, min: 140, keep: 160 });
  const [listHidden, setListHidden] = useSetting(storage.settings.listHidden);
  const codeMenu = useCodeMenu({
    projectId,
    dir: vm.file?.scope === "project" ? (vm.worktree ?? ctx.project.repo_path) : undefined,
  });

  const onEditorReady = useSecretDecorations({
    format: vm.file?.format ?? "text",
    maskSecrets: vm.file?.mask_secrets ?? false,
    revealed: vm.revealed,
  });

  const transformQuoteCode = (code: string, fromLine: number, toLine: number) => {
    if (!vm.file?.mask_secrets) return code;
    const full = vm.valueRef.current?.() ?? vm.draft;
    return quoteMaskedLines(full, vm.file.format, fromLine, toLine, true);
  };

  const shared = vm.file ? sharedWithLabel(vm.file.shared_with) : null;

  return (
    <div className={cx("aiconfig-pane", listSize.resizing && "is-resizing")}>
      {listHidden ? (
        <ListRail label="AI の設定の一覧を表示" onShow={() => setListHidden(false)} />
      ) : (
        <>
          <aside ref={listPaneRef} className="aiconfig-sidebar" style={{ width: listSize.size }} aria-label="AI の設定の一覧">
            <AiConfigList
              projectId={projectId}
              worktree={ctx.worktree}
              worktreeVersion={vm.listVersion}
              onWorktreeChange={ctx.setWorktree}
              data={vm.list}
              loading={vm.listLoading}
              selectedPath={vm.selectedPath}
              dirtyPath={vm.dirty ? vm.selectedPath : null}
              onSelect={(entry) => void vm.openPath(entry.path)}
              onCreate={(entry) => void vm.createEntry(entry)}
              onOpenDeletedHistory={(entry) => void vm.openDeletedHistory(entry)}
              onRefresh={() => void vm.loadList()}
              onHideList={() => setListHidden(true)}
            />
          </aside>
          <div className="aiconfig-splitter" {...listSize.handle} />
        </>
      )}
      <main className="aiconfig-main" onContextMenu={codeMenu.onContextMenu}>
        {vm.file && (
          <header className="aiconfig-header">
            <div className="aiconfig-header-title">
              <span className="aiconfig-header-path">
                {vm.file.display_path}
                {vm.dirty && " ●"}
              </span>
              <span className="aiconfig-badge">{AI_CONFIG_SCOPE_LABELS[vm.file.scope]}</span>
              {vm.file.read_only && <span className="aiconfig-badge">見るだけ</span>}
              {shared && <span className="aiconfig-badge">{shared}</span>}
              {vm.file.symlink && <span className="aiconfig-badge aiconfig-badge-link">{symlinkLabel(vm.file.symlink)}</span>}
            </div>
            <div className="aiconfig-header-actions">
              {vm.file.mask_secrets && (
                <button
                  type="button"
                  className="btn"
                  data-size="sm"
                  onClick={() => vm.setRevealed((v) => !v)}
                  title={vm.revealed ? "秘密の値を伏せる" : "秘密の値を見せる"}
                >
                  {vm.revealed ? <EyeOff size={13} /> : <Eye size={13} />}
                  {vm.revealed ? "伏せる" : "見せる"}
                </button>
              )}
              {vm.snapshots.length > 0 && (
                <label className="aiconfig-history-select">
                  <History size={13} />
                  <select
                    aria-label="前の中身"
                    value={vm.activeSnapshot?.meta.id ?? ""}
                    onChange={(e) => {
                      const id = e.target.value;
                      if (!id) vm.setActiveSnapshot(null);
                      else if (vm.file) void vm.viewSnapshot(vm.file.path, id);
                    }}
                  >
                    <option value="">前の中身 ▾</option>
                    {vm.snapshots.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.initial ? "初めの中身" : s.deleted ? "消したとき" : formatFullDateTime(s.saved_at)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!vm.file.read_only && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    data-size="sm"
                    disabled={!vm.dirty || vm.saving}
                    onClick={() => void vm.saveContent(vm.valueRef.current?.() ?? vm.draft)}
                  >
                    <Save size={13} />
                    保存
                  </button>
                  <button type="button" className="btn" data-size="sm" onClick={() => void vm.deleteCurrent()} title="消す">
                    <Trash2 size={13} />
                  </button>
                </>
              )}
            </div>
          </header>
        )}

        <div className="aiconfig-banners">
          <ErrorText message={vm.error ?? undefined} />
          {vm.syntaxError && (
            <div className="aiconfig-banner aiconfig-banner-error" role="alert">
              書き方に誤りがあるため保存できません
              {vm.syntaxError.line ? `（${vm.syntaxError.line} 行${vm.syntaxError.column ? ` ${vm.syntaxError.column} 列` : ""}）` : ""}
              : {vm.syntaxError.message}
            </div>
          )}
          {vm.externalChanged && (
            <div className="aiconfig-banner aiconfig-banner-warn" role="status">
              <span>外からファイルが変更されました。</span>
              {vm.file && (
                <button type="button" className="btn" data-size="sm" onClick={() => void vm.openPath(vm.file!.path, undefined, { skipConfirm: true })}>
                  読み直す
                </button>
              )}
            </div>
          )}
          {vm.saveNotice && (
            <div className="aiconfig-banner aiconfig-banner-ok" role="status">
              {vm.saveNotice}
            </div>
          )}
          {vm.file?.is_empty_skill && (
            <div className="aiconfig-banner aiconfig-banner-warn" role="status">
              先頭に名前と説明（`---` の frontmatter）を書くまで、AI のスキルとして読まれません。
            </div>
          )}
          {vm.file?.notices.map((msg, i) => (
            <div key={i} className="aiconfig-banner aiconfig-banner-warn" role="status">
              {msg}
            </div>
          ))}
        </div>

        <div className="aiconfig-body">
          {vm.activeSnapshot ? (
            <AiConfigHistoryView
              snapshot={vm.activeSnapshot}
              currentContent={vm.file ? vm.draft : ""}
              format={vm.file?.format ?? vm.deletedTarget?.format ?? "text"}
              maskSecrets={vm.file ? vm.file.mask_secrets : vm.deletedTarget ? vm.deletedTarget.scope !== "project" : true}
              revealed={vm.revealed}
              restoring={vm.restoring}
              onToggleReveal={() => vm.setRevealed((v) => !v)}
              onRestore={() => void vm.restoreActiveSnapshot()}
              onClose={() => vm.setActiveSnapshot(null)}
            />
          ) : vm.loadingFile ? (
            <p className="muted small aiconfig-placeholder">読み込み中…</p>
          ) : !vm.file ? (
            <p className="muted small aiconfig-placeholder">左の一覧から AI の設定ファイルを選ぶと、ここで確認・編集できます。</p>
          ) : vm.file.too_large ? (
            <p className="muted small aiconfig-placeholder">1MB を超えているため、この画面では開けません。</p>
          ) : (
            <Suspense fallback={<p className="muted small aiconfig-placeholder">エディタを準備しています…</p>}>
              <CodeEditor
                key={`${projectId}:${vm.worktree ?? ""}:${vm.file.path}:${vm.file.read_only ? "ro" : "rw"}:${vm.editorGen}`}
                path={vm.file.display_path}
                initialValue={vm.file.content}
                savedValue={vm.file.content}
                onChange={vm.setDraft}
                onSave={(content) => void vm.saveContent(content)}
                valueRef={vm.valueRef}
                cursorRef={vm.cursorRef}
                line={vm.openLine}
                readOnly={vm.file.read_only}
                transformQuoteCode={vm.file.mask_secrets ? transformQuoteCode : undefined}
                onEditorReady={vm.file.mask_secrets ? onEditorReady : undefined}
              />
            </Suspense>
          )}
        </div>
        {codeMenu.element}
      </main>
    </div>
  );
}
