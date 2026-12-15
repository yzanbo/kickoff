import "./HistoryView.css";
import { Archive, ArrowDown, ArrowUp, Check, Cloud, ExternalLink, FolderOpen, GitBranch, History, Plus, Tag, Trash2 } from "lucide-react";
import { useState, type MouseEvent } from "react";
import type { GitRefs } from "@shared/git/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import { cx } from "@/foundation/ui/lib/cx";
import { Chevron } from "@/foundation/ui/kit/Chevron";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { GitHubMark } from "@/features/git/ui/GitHubMark";
import { IconButton, RefreshButton } from "@/foundation/ui/kit/IconButton";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { RefItem, RefSection } from "./RefList";
import type { GitLogController } from "./useGitLog";
import type { RefTarget } from "./refTarget";
import { groupBranches } from "./refGroups";
import type { WorktreeOps } from "./useWorktreeOps";
import { WorkplaceMarks } from "@/foundation/ui/workplace/workplaceDecor";
import { canOpenExternal, openExternal } from "@/foundation/ui/external/native";

/** 追いかけているリモートとの進み・遅れ（どちらもなければ出さない） */
function SyncNote({ branch }: { branch?: GitRefs["branches"][number] }) {
  if (!branch || (branch.ahead === 0 && branch.behind === 0)) return null;
  return (
    <span className="ref-sync" title={`追いかけているリモートより ${branch.ahead} 進み・${branch.behind} 遅れ`}>
      {branch.ahead > 0 && (
        <>
          {branch.ahead}
          <ArrowUp size={11} aria-label="進んでいる" />
        </>
      )}
      {branch.behind > 0 && (
        <>
          {branch.behind}
          <ArrowDown size={11} aria-label="遅れている" />
        </>
      )}
    </span>
  );
}

/**
 * リモート 1 つ（名前の行で開閉。GitHub を指す remote は GitHub のマーク、ほかは雲。初めは閉じておき、絞り込んでいる間は開く）。
 * 中の行はリモートのブランチ（押すとそのコミットを選ぶ・右クリックでメニュー）
 */
/** 押した行を選ぶ（key は行の印。選んでいるかは isPicked） */
interface RowPick {
  pick: (key: string, hash: string) => void;
  isPicked: (key: string, hash: string) => boolean;
}

function RemoteGroup({
  remote,
  forceOpen,
  rows,
  onRefMenu,
}: {
  remote: GitRefs["remotes"][number];
  forceOpen: boolean;
  rows: RowPick;
  onRefMenu: (e: MouseEvent, target: RefTarget) => void;
}) {
  const [open, setOpen] = useState(false);
  const shown = open || forceOpen;
  return (
    <li>
      <button type="button" className="ref-remote-name" aria-expanded={shown} title={`${remote.name}（${remote.branches.length} 本のブランチ）`} onClick={() => setOpen(!shown)}>
        <Chevron open={shown} />
        {remote.github ? <GitHubMark size={14} /> : <Cloud size={14} aria-hidden />}
        <span className="ref-name">{remote.name}</span>
      </button>
      {shown && (
        <ul className="ref-items">
          {remote.branches.map((b) => (
            <RefItem
              key={b.name}
              icon={<GitBranch size={14} aria-hidden />}
              name={b.name.slice(remote.name.length + 1)}
              depth={1}
              selected={rows.isPicked(`remote:${b.name}`, b.hash)}
              onClick={() => rows.pick(`remote:${b.name}`, b.hash)}
              onContextMenu={(e) => onRefMenu(e, { kind: "remote", name: b.name })}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/** 作業場所のフォルダを Finder・VS Code で開くボタン（Mac のアプリだけ） */
function FolderButtons({ path }: { path: string }) {
  if (!canOpenExternal()) return null;
  return (
    <>
      <IconButton icon={FolderOpen} label="Finder で開く" iconSize={14} onClick={() => void openExternal({ kind: "path", path })} />
      <IconButton icon={ExternalLink} label="VS Code で開く" iconSize={14} onClick={() => void openExternal({ kind: "vscode", path })} />
    </>
  );
}

/**
 * 履歴の左の一覧: すべてのコミット・本体・ワークツリー・リモート・タグ・退避（stash）。ブランチは取り出している作業場所で分ける
 * （本体 = 本体で取り出しているブランチと、どこにも取り出していないブランチ / ワークツリー = ワークツリーごとに取り出しているブランチ。`groupBranches`）。
 * 名前で絞り込め、押すとそのコミットを表で選ぶ。ブランチ・リモートのブランチ・タグの右クリックで、そのメニュー（onRefMenu。ワークツリーの行はワークツリーの項目も）、
 * 退避の右クリックで戻す・適用・削除（onStashMenu）。
 * busy は実行中のブランチの操作
 */
export function HistorySidebar({
  projectId,
  log,
  busy,
  worktreeActions,
  selectedHash,
  pickedKey,
  onPick,
  onRefMenu,
  onStashMenu,
}: {
  projectId: number;
  log: GitLogController;
  busy: string | null;
  worktreeActions: WorktreeOps;
  /** 表で選んでいるコミット（押した行がまだそのコミットを選んでいる間だけ、その行を選んでいる見た目にする） */
  selectedHash?: string;
  /**
   * 押した行の鍵（どの行を選んだか見て分かるようにする。⌘K でブランチを頼まれたときは画面が決める）。同じコミットを指す行（ブランチとリモート・タグなど）が
   * 重なっても、押した 1 行だけを選ぶ。表でほかのコミットを選んだら、どの行も選ばない
   */
  pickedKey: { value: string | null; set: (key: string) => void };
  onPick: (key: string, hash: string) => void;
  onRefMenu: (e: MouseEvent, target: RefTarget) => void;
  /** 退避の行の右クリック（戻す・適用・削除。ref は "stash@{0}" の形） */
  onStashMenu: (e: MouseEvent, ref: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const rows: RowPick = {
    pick: (key, hash) => {
      pickedKey.set(key);
      onPick(key, hash);
    },
    isPicked: (key, hash) => pickedKey.value === key && selectedHash === hash,
  };
  const refs = log.refs;
  const match = (name: string) => name.toLowerCase().includes(filter.trim().toLowerCase());
  const current = refs?.branches.find((b) => b.current);
  const mainTree = log.worktrees?.find((w) => w.main);
  const groups = groupBranches(refs?.branches ?? [], log.worktrees ?? [], match);
  const remotes = refs?.remotes.map((r) => ({ ...r, branches: r.branches.filter((b) => match(b.name)) })).filter((r) => r.branches.length > 0) ?? [];
  const tags = refs?.tags.filter((t) => match(t.name)) ?? [];
  const stashes = refs?.stashes.filter((s) => match(s.message)) ?? [];
  const worktreeMenu = (e: MouseEvent, w: GitWorktree) => {
    if (w.branch) onRefMenu(e, { kind: "branch", name: w.branch, worktree: w.path });
    else e.preventDefault();
  };

  return (
    <>
      <header className="changes-head bar">
        <span className="changes-branch">履歴</span>
        {busy && <span className="muted small">{busy}中…</span>}
        <span className="spacer" />
        <RefreshButton label="履歴を取り直す" busy={false} onClick={log.refresh} />
      </header>
      <button className={cx("list-item ref-all", current && rows.isPicked("all", current.hash) && "selected")} onClick={() => current && rows.pick("all", current.hash)}>
        <History size={15} aria-hidden /> すべてのコミット
      </button>
      <SearchField value={filter} onChange={setFilter} placeholder="絞り込む" label="ブランチ・タグを絞り込む" />
      {/* 見出し・すべてのコミット・絞り込む欄は残し、ブランチなどの一覧だけを流す */}
      <div className="changes-scroll">
        <ErrorText message={log.error} className="code-search-message" />
        <RefSection title="本体" count={groups.main.length} action={mainTree && <FolderButtons path={mainTree.path} />}>
          {groups.main.map((b) => (
            <RefItem
              key={b.name}
              icon={b.current ? <Check size={14} aria-hidden /> : <GitBranch size={14} aria-hidden />}
              name={b.name}
              title={b.name === mainTree?.branch ? `${b.name}（本体で取り出しています）` : b.name}
              active={b.current}
              selected={rows.isPicked(`branch:${b.name}`, b.hash)}
              note={b.name === mainTree?.branch && !b.current ? "取り出し中" : <SyncNote branch={b} />}
              onClick={() => rows.pick(`branch:${b.name}`, b.hash)}
              onContextMenu={(e) => onRefMenu(e, { kind: "branch", name: b.name })}
            />
          ))}
        </RefSection>
        <RefSection
          title="ワークツリー"
          count={groups.worktrees.length}
          always
          action={<IconButton icon={Plus} label="ワークツリーを作る" iconSize={14} onClick={() => void worktreeActions.createWorktree()} />}
        >
          {groups.worktrees.map(({ worktree: w, branch }) => (
            <RefItem
              key={w.path}
              icon={branch?.current ? <Check size={14} aria-hidden /> : <GitBranch size={14} aria-hidden />}
              name={w.branch ?? "（ブランチなし）"}
              title={w.path}
              active={branch?.current}
              note={
                w.prunable || w.folder_missing ? (
                  w.prunable ? "なくなっています" : "プロジェクトのフォルダがありません"
                ) : (
                  <>
                    <WorkplaceMarks projectId={projectId} path={w.path} iconOnly />
                    <SyncNote branch={branch} />
                  </>
                )
              }
              selected={rows.isPicked(`worktree:${w.path}`, w.head)}
              onClick={() => rows.pick(`worktree:${w.path}`, w.head)}
              onContextMenu={(e) => worktreeMenu(e, w)}
              actions={
                <>
                  <FolderButtons path={w.path} />
                  <IconButton icon={Trash2} label="ワークツリーを消す" iconSize={14} onClick={() => void worktreeActions.removeWorktree(w)} />
                </>
              }
            />
          ))}
        </RefSection>
        <ErrorText message={worktreeActions.error} className="code-search-message" />
        <RefSection title="リモート" count={remotes.length}>
          {remotes.map((r) => (
            <RemoteGroup key={r.name} remote={r} forceOpen={filter.trim() !== ""} rows={rows} onRefMenu={onRefMenu} />
          ))}
        </RefSection>
        <RefSection title="タグ" count={tags.length}>
          {tags.map((t) => (
            <RefItem
              key={t.name}
              icon={<Tag size={14} aria-hidden />}
              name={t.name}
              selected={rows.isPicked(`tag:${t.name}`, t.hash)}
              onClick={() => rows.pick(`tag:${t.name}`, t.hash)}
              onContextMenu={(e) => onRefMenu(e, { kind: "tag", name: t.name })}
            />
          ))}
        </RefSection>
        <RefSection title="退避（stash）" count={stashes.length}>
          {stashes.map((s) => (
            <RefItem key={s.ref} icon={<Archive size={14} aria-hidden />} name={s.message} selected={rows.isPicked(`stash:${s.ref}`, s.hash)} onClick={() => rows.pick(`stash:${s.ref}`, s.hash)} onContextMenu={(e) => onStashMenu(e, s.ref)} />
          ))}
        </RefSection>
      </div>
    </>
  );
}
