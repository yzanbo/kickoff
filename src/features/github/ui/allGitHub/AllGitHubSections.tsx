import type { ReactNode } from "react";
import { GitPullRequest, type LucideIcon } from "lucide-react";
import type { GitHubKind } from "@shared/chat/types";
import type { GitHubItem, GitHubMineItem } from "@shared/github/types";
import { defaultGitHubFilter } from "@shared/github/searchQuery";
import { errorText, useQuery } from "@/foundation/ui/query";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { cx } from "@/foundation/ui/lib/cx";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { FOLD_ROW, FoldHead } from "@/foundation/ui/kit/FoldHead";
import { RefreshButton } from "@/foundation/ui/kit/IconButton";
import { ExternalAnchor } from "@/foundation/ui/external/ExternalAnchor";
import { useChatsLinkedTo } from "@/features/chat/ui";
import { githubApi } from "@/features/github/ui/api/github";
import { GITHUB_GATE_TEXT, GitHubConnectionGate } from "@/features/github/ui/GitHubConnectionGate";
import { GitHubItemRow } from "@/features/github/ui/GitHubItemRow";
import { githubRepoUrl } from "@/features/github/ui/githubLinks";
import { githubRefresh } from "@/features/github/ui/githubRefresh";
import { useGitHubList } from "@/features/github/ui/useGitHubList";
import { useWhenVisible } from "@/features/github/ui/useWhenVisible";
import { ALL_GITHUB_KIND_LABELS } from "@/features/github/ui/allGitHubKinds";
import { ALL_GITHUB_FOLD_PLACE, isSelectedItem, mineFailureText, type AllGitHubSection, type AllGitHubSelection } from "./allGitHubModel";

/** 行を押したとき（開いているものにする） */
type OnOpen = (s: AllGitHubSelection) => void;

/** 欄 1 つの枠（見出し = 名前と開閉。中身は開いている間だけ描く = 閉じた欄は GitHub に聞かない） */
export function AllGitHubSectionFrame({ section, icon, label, children }: { section: AllGitHubSection; icon?: LucideIcon; label: ReactNode; children: ReactNode }) {
  const fold = useFold(ALL_GITHUB_FOLD_PLACE, section.foldKey, { defaultOpen: section.defaultOpen });
  return (
    <section className="all-github-section" aria-label={section.title}>
      <FoldHead look={FOLD_ROW} className="all-github-section-head" open={fold.open} onToggle={fold.toggle} icon={icon} label={label} />
      <Collapse open={fold.open}>{children}</Collapse>
    </section>
  );
}

/** 欄の中のいちばん上の行（連携先のリポジトリ・件数・取り直し） */
export function SectionBar({ link, count, busy, onRefresh }: { link?: { href: string; label: string; tip: string }; count: string; busy: boolean; onRefresh: () => void }) {
  return (
    <div className="all-github-section-bar muted small">
      {link && (
        <ExternalAnchor className="github-repo-link" href={link.href} data-tip={link.tip}>
          {link.label}
        </ExternalAnchor>
      )}
      <span className="spacer" />
      <span>{count}</span>
      <RefreshButton label="GitHub から取り直す" iconSize={12} busy={busy} onClick={onRefresh} />
    </div>
  );
}

/**
 * 「自分に関わるもの」の中身: Kickoff のプロジェクトの連携先の中の、自分に関わる開いている issue・PR（コアの GET /api/github/mine。プロジェクトごとのアカウントで聞く）。
 * 行にはどのプロジェクトのものかの札。聞けなかったプロジェクトは名前と理由を出し、ほかは出す
 */
export function MineSectionBody({ kind, projectIds, names, selected, onOpen }: { kind: GitHubKind; projectIds: number[]; names: ReadonlyMap<number, string>; selected: AllGitHubSelection | null; onOpen: OnOpen }) {
  const key = projectIds.join(",");
  const list = useQuery(projectIds.length ? ["allGitHub.mine", kind, key] : null, () => githubApi.githubMine(kind, projectIds), { keepPrevious: true, ...githubRefresh() });
  const data = list.data;
  if (projectIds.length === 0) return <p className="muted small all-github-note">プロジェクトがありません。</p>;
  return (
    <div className={cx("all-github-items", list.loading && data && "stale")} aria-busy={list.loading || undefined}>
      <SectionBar count={data ? `${data.items.length} 件` : ""} busy={list.loading} onRefresh={() => void list.reload()} />
      <ErrorText className="all-github-note" message={errorText(list.error)} />
      {data?.failures.map((f) => <ErrorText key={f.project_ids.join(",")} className="all-github-note" message={mineFailureText(f, names)} />)}
      {!data && !list.error && <p className="muted small all-github-note">読み込み中…</p>}
      {data && data.items.length === 0 && <p className="muted small all-github-note">自分に関わる開いている {ALL_GITHUB_KIND_LABELS[kind]} はありません。</p>}
      {data?.items.map((e) => (
        <MineRow key={`${e.project_id}:${e.item.number}`} entry={e} name={names.get(e.project_id) ?? ""} selected={isSelectedItem(selected, e.project_id, e.item.kind, e.item.number)} onOpen={onOpen} />
      ))}
      {data?.truncated && <p className="muted small all-github-note">多いため、アカウントごとに更新が新しい 100 件までを出しています。</p>}
    </div>
  );
}

/** 「自分に関わるもの」の 1 行（そのプロジェクトの、結び付いたチャットの印も） */
function MineRow({ entry, name, selected, onOpen }: { entry: GitHubMineItem; name: string; selected: boolean; onOpen: OnOpen }) {
  const { project_id: projectId, repo, item } = entry;
  const linked = useChatsLinkedTo(projectId, repo);
  const project = { id: projectId, name };
  const open = (i: GitHubItem) => onOpen({ kind: i.kind, projectId, number: i.number });
  return <GitHubItemRow item={item} selected={selected} chats={linked.get(`${item.kind}:${item.number}`)} project={project} onOpen={open} />;
}

/** プロジェクトの欄の中身（issue・PR）: 連携先が使えなければ GitHub の画面と同じ文で理由、使えれば開いているものの一覧 */
export function ProjectItemsBody({ projectId, kind, selected, onOpen }: { projectId: number; kind: GitHubKind; selected: AllGitHubSelection | null; onOpen: OnOpen }) {
  return (
    <GitHubConnectionGate projectId={projectId} icon={GitPullRequest} text={GITHUB_GATE_TEXT} compact>
      {({ host, repo }) => <ProjectItems projectId={projectId} host={host} repo={repo} kind={kind} selected={selected} onOpen={onOpen} />}
    </GitHubConnectionGate>
  );
}

/** プロジェクトの連携先の開いている issue・PR（更新が新しい順。GitHub の画面の既定の絞り込みと同じ一覧で、続きは下まで送ると読む） */
function ProjectItems({ projectId, host, repo, kind, selected, onOpen }: { projectId: number; host: string; repo: string; kind: GitHubKind; selected: AllGitHubSelection | null; onOpen: OnOpen }) {
  const filter = defaultGitHubFilter(kind);
  const list = useGitHubList(projectId, filter);
  const linked = useChatsLinkedTo(projectId, repo);
  const page = list.page;
  const moreRef = useWhenVisible<HTMLButtonElement>(list.loadMore, !!page?.cursor && !list.loadingMore && !list.loading, page?.items.length);
  const open = (item: GitHubItem) => onOpen({ kind: item.kind, projectId, number: item.number });
  return (
    <div className={cx("all-github-items", list.loading && page && "stale")} aria-busy={list.loading || undefined}>
      <SectionBar link={{ href: githubRepoUrl(host, repo), label: repo, tip: "GitHub でリポジトリを開く" }} count={page ? `${page.total.toLocaleString()} 件` : ""} busy={list.loading} onRefresh={list.refresh} />
      <ErrorText className="all-github-note" message={list.error ?? undefined} />
      {!page && !list.error && <p className="muted small all-github-note">読み込み中…</p>}
      {page && page.items.length === 0 && <p className="muted small all-github-note">開いている {ALL_GITHUB_KIND_LABELS[kind]} はありません。</p>}
      {page?.items.map((item) => (
        <GitHubItemRow key={item.number} item={item} selected={isSelectedItem(selected, projectId, item.kind, item.number)} fresh={list.fresh.has(item.number)} chats={linked.get(`${item.kind}:${item.number}`)} onOpen={open} />
      ))}
      {page?.cursor && (
        <button ref={moreRef} type="button" className="btn github-more" data-size="sm" disabled={list.loadingMore} onClick={list.loadMore}>
          {list.loadingMore ? "読み込み中…" : `続きを読む（${page.items.length} / ${page.total.toLocaleString()} 件）`}
        </button>
      )}
    </div>
  );
}
