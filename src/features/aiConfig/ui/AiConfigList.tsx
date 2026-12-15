// AI の設定タブの左の一覧（すべての AI・AI ごとの欄・管理者/このプロジェクト/すべてのプロジェクト・①②③・作る・消したファイル）
import "./AiConfigList.css";
import { ChevronDown, ChevronRight, FileText, FolderPlus, History, Link2, Lock, Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import type { AiConfigEntry, AiConfigList as AiConfigListData, AiConfigScopeGroup, AiConfigSection } from "@shared/aiConfig/types";
import { cx } from "@/foundation/ui/lib/cx";
import { ListHideButton } from "@/foundation/ui/kit/ListRail";
import { WorktreePicker } from "@/foundation/ui/workplace/WorktreePicker";
import { sharedWithLabel, symlinkLabel } from "./aiConfigModel";

interface Props {
  projectId: number;
  worktree: string | null;
  worktreeVersion: number;
  onWorktreeChange(wt: string | null): void;
  data: AiConfigListData | null;
  loading: boolean;
  selectedPath: string | null;
  dirtyPath: string | null;
  onSelect(entry: AiConfigEntry): void;
  onCreate(entry: AiConfigEntry): void;
  onOpenDeletedHistory(entry: AiConfigEntry): void;
  onRefresh(): void;
  onHideList(): void;
}

function EntryRow({
  entry,
  selected,
  dirty,
  onSelect,
  onCreate,
  onOpenDeletedHistory,
}: {
  entry: AiConfigEntry;
  selected: boolean;
  dirty: boolean;
  onSelect(entry: AiConfigEntry): void;
  onCreate(entry: AiConfigEntry): void;
  onOpenDeletedHistory(entry: AiConfigEntry): void;
}) {
  if (entry.create_folder_template) {
    return (
      <div className="aiconfig-row aiconfig-row-action">
        <button type="button" className="aiconfig-create-folder-btn" onClick={() => onCreate(entry)}>
          <FolderPlus size={13} />
          <span>{entry.create_folder_template.label}</span>
          <span className="aiconfig-row-sub">{entry.create_folder_template.dir}</span>
        </button>
      </div>
    );
  }

  const shared = sharedWithLabel(entry.shared_with);
  const canOpen = entry.exists && (!entry.symlink || !entry.symlink.broken);

  return (
    <div className={cx("aiconfig-row", selected && "is-selected", !entry.exists && "is-missing", entry.unread && "is-unread")}>
      <button
        type="button"
        className="aiconfig-row-main"
        disabled={!canOpen && !entry.has_snapshots}
        onClick={() => (canOpen ? onSelect(entry) : entry.has_snapshots && onOpenDeletedHistory(entry))}
        title={entry.notices.join("\n") || entry.display_path}
      >
        <span className="aiconfig-row-head">
          {entry.symlink ? <Link2 size={12} className="aiconfig-icon" /> : entry.read_only ? <Lock size={12} className="aiconfig-icon" /> : <FileText size={12} className="aiconfig-icon" />}
          <span className="aiconfig-row-path">
            {entry.display_path}
            {dirty && " ●"}
          </span>
        </span>
        <span className="aiconfig-row-meta">
          {entry.role && <span className="aiconfig-badge">{entry.role}</span>}
          {entry.symlink && <span className="aiconfig-badge aiconfig-badge-link">{symlinkLabel(entry.symlink)}</span>}
          {shared && <span className="aiconfig-badge">{shared}</span>}
          {entry.unread && <span className="aiconfig-badge aiconfig-badge-warn">読まれていない</span>}
          {entry.overridden_by_managed && <span className="aiconfig-badge aiconfig-badge-warn">管理者が優先</span>}
          {entry.remembered_link_target && !entry.exists && (
            <span className="aiconfig-badge aiconfig-badge-link">元のリンク先: {entry.remembered_link_target}</span>
          )}
        </span>
      </button>
      <span className="aiconfig-row-ops">
        {!entry.exists && entry.has_snapshots && (
          <button type="button" className="aiconfig-mini-btn" title="前の中身から戻す" onClick={() => onOpenDeletedHistory(entry)}>
            <History size={12} />
          </button>
        )}
        {(!entry.exists || entry.symlink?.broken) && !entry.read_only && (
          <button type="button" className="aiconfig-mini-btn" onClick={() => onCreate(entry)}>
            <Plus size={12} />
            作る
          </button>
        )}
      </span>
    </div>
  );
}

function ScopeBlock({
  group,
  selectedPath,
  dirtyPath,
  onSelect,
  onCreate,
  onOpenDeletedHistory,
}: {
  group: AiConfigScopeGroup;
  selectedPath: string | null;
  dirtyPath: string | null;
  onSelect(entry: AiConfigEntry): void;
  onCreate(entry: AiConfigEntry): void;
  onOpenDeletedHistory(entry: AiConfigEntry): void;
}) {
  const [showUnmanaged, setShowUnmanaged] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);

  return (
    <div className="aiconfig-scope">
      <div className="aiconfig-scope-label">{group.label}</div>
      {group.known.map((entry) => (
        <EntryRow
          key={`${group.scope}:${entry.path}:${entry.create_folder_template ? "tpl" : "f"}`}
          entry={entry}
          selected={selectedPath === entry.path && !entry.create_folder_template}
          dirty={dirtyPath === entry.path}
          onSelect={onSelect}
          onCreate={onCreate}
          onOpenDeletedHistory={onOpenDeletedHistory}
        />
      ))}
      {group.other.length > 0 && (
        <div className="aiconfig-subblock">
          <div className="aiconfig-sub-label">その他</div>
          {group.other.map((entry) => (
            <EntryRow
              key={`other:${entry.path}`}
              entry={entry}
              selected={selectedPath === entry.path}
              dirty={dirtyPath === entry.path}
              onSelect={onSelect}
              onCreate={onCreate}
              onOpenDeletedHistory={onOpenDeletedHistory}
            />
          ))}
          {group.other_more > 0 && <div className="aiconfig-more muted small">ほかに {group.other_more} 件</div>}
        </div>
      )}
      {group.deleted.length > 0 && (
        <div className="aiconfig-subblock">
          <button type="button" className="aiconfig-fold-btn" onClick={() => setShowDeleted((v) => !v)}>
            {showDeleted ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            消したファイル（{group.deleted.length}）
          </button>
          {showDeleted &&
            group.deleted.map((entry) => (
              <EntryRow
                key={`del:${entry.path}`}
                entry={entry}
                selected={selectedPath === entry.path}
                dirty={false}
                onSelect={onSelect}
                onCreate={onCreate}
                onOpenDeletedHistory={onOpenDeletedHistory}
              />
            ))}
        </div>
      )}
      {group.unmanaged.length > 0 && (
        <div className="aiconfig-subblock">
          <button type="button" className="aiconfig-fold-btn" onClick={() => setShowUnmanaged((v) => !v)}>
            {showUnmanaged ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            人が直さないもの・ログインの証明（{group.unmanaged.length}）
          </button>
          {showUnmanaged && (
            <ul className="aiconfig-unmanaged-list">
              {group.unmanaged.map((entry) => (
                <li key={entry.display_path} className="aiconfig-unmanaged-item">
                  {entry.display_path}
                  {entry.is_dir ? "/" : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function SectionBlock({
  section,
  selectedPath,
  dirtyPath,
  onSelect,
  onCreate,
  onOpenDeletedHistory,
}: {
  section: AiConfigSection;
  selectedPath: string | null;
  dirtyPath: string | null;
  onSelect(entry: AiConfigEntry): void;
  onCreate(entry: AiConfigEntry): void;
  onOpenDeletedHistory(entry: AiConfigEntry): void;
}) {
  const [open, setOpen] = useState(!section.collapsed);
  return (
    <section className="aiconfig-section">
      <button type="button" className="aiconfig-section-head" onClick={() => setOpen((v) => !v)}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span className="aiconfig-section-title">{section.label}</span>
        {!section.installed && <span className="aiconfig-badge">CLI が入っていません</span>}
      </button>
      {open &&
        section.groups.map((group) => (
          <ScopeBlock
            key={group.scope}
            group={group}
            selectedPath={selectedPath}
            dirtyPath={dirtyPath}
            onSelect={onSelect}
            onCreate={onCreate}
            onOpenDeletedHistory={onOpenDeletedHistory}
          />
        ))}
    </section>
  );
}

export function AiConfigList({
  projectId,
  worktree,
  worktreeVersion,
  onWorktreeChange,
  data,
  loading,
  selectedPath,
  dirtyPath,
  onSelect,
  onCreate,
  onOpenDeletedHistory,
  onRefresh,
  onHideList,
}: Props) {
  return (
    <div className="aiconfig-list">
      <div className="aiconfig-list-top">
        {data && !data.is_common && (
          <WorktreePicker projectId={projectId} value={worktree ?? undefined} onChange={(wt) => onWorktreeChange(wt ?? null)} version={worktreeVersion} />
        )}
        <button type="button" className="aiconfig-refresh-btn" onClick={onRefresh} disabled={loading} title="一覧を読み直す">
          <RefreshCw size={13} />
        </button>
        <ListHideButton label="AI の設定の一覧を隠す" size={14} onHide={onHideList} />
      </div>
      <div className="aiconfig-list-scroll">
        {!data && loading && <p className="muted small aiconfig-empty">読み込み中…</p>}
        {data && data.sections.length === 0 && <p className="muted small aiconfig-empty">表示できる AI の設定がありません</p>}
        {data?.sections.map((section) => (
          <SectionBlock
            key={section.id}
            section={section}
            selectedPath={selectedPath}
            dirtyPath={dirtyPath}
            onSelect={onSelect}
            onCreate={onCreate}
            onOpenDeletedHistory={onOpenDeletedHistory}
          />
        ))}
      </div>
    </div>
  );
}
