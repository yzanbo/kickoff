import { Tag } from "lucide-react";
import { hasUserProjects } from "@shared/projects/kinds";
import { StatusCard } from "@/foundation/ui/kit/StatusCard";
import { AllProjectsKanban } from "./KanbanBoard";
import { GitHubStatusCard, useGitHubStatus, useProviders } from "@/features/ai/ui";
import { StateScopeGroups } from "@/features/chatList/ui";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { HoistableHeader } from "@/foundation/ui/shell/WindowHeaderContent";
import { ProjectSwitcher, tagLabel, useVisibleProjects, TagFilterNotice, NoProjectsWelcome } from "@/features/projects/ui";
import type { ActiveScope } from "@shared/chatList/activeChats";

/** 全プロジェクトの画面の見出しの組（範囲が 1 つなので、組の下の一覧に範囲の切り替えは出ない） */
const ALL_SCOPE: readonly ActiveScope[] = ["all"];

/**
 * 全プロジェクト: 全プロジェクトのチャットのカンバン（見出しはプロジェクトの画面と同じ形。名前から各プロジェクトへ切り替えられる）。
 * ここではチャットを開かず、カードを押すとそのプロジェクトへ移って開く（AllProjectsKanban）
 */
export function AllProjectsPage() {
  const providers = useProviders();
  const github = useGitHubStatus();
  const claude = providers.data?.find((p) => p.id === "claude");
  // しまった（アーカイブした）プロジェクトは、全プロジェクトの画面に出さない。サイドバーの「タグ」で絞り込んでいれば、合うものだけ
  const { active: all, visible: shown, archived, tagFilter } = useVisibleProjects();
  const notReady = (!providers.loading && !claude?.logged_in) || (!github.loading && !github.data?.logged_in);

  return (
    <div className="page page-wide page-board">
      <HoistableHeader className="page-header project-header">
        <div className="project-title-row">
          <h1>
            <ProjectSwitcher />
          </h1>
          <TagFilterNotice filter={tagFilter} />
          <div className="project-stats">
            {/* 状態の数の組は「すべて」だけ（範囲はサイドバーに出ているプロジェクト。子チャットも数える） */}
            <StateScopeGroups project={null} scopes={ALL_SCOPE} />
          </div>
        </div>
      </HoistableHeader>
      {notReady && (
        <section className="section">
          <div className="card-grid">
            <StatusCard title="Claude Code" ok={providers.loading ? undefined : Boolean(claude?.logged_in)} detail={providers.error ?? claude?.detail ?? "確認中…"} />
            <GitHubStatusCard github={github} />
          </div>
        </section>
      )}
      {/* 共通はタグによらずいつも出るので、案内は利用者のプロジェクトで決める（共通だけのときもプロジェクトの始め方を出す） */}
      {!hasUserProjects(shown) && hasUserProjects(all) ? (
        // タグで絞り込んで、合うプロジェクトがないとき
        <EmptyState
          icon={Tag}
          title="合うプロジェクトがありません"
          actions={
            <button type="button" className="btn" onClick={tagFilter.clear}>
              絞り込みを外す
            </button>
          }
        >
          タグ「{tagFilter.selected.map(tagLabel).join("、")}」が付いたプロジェクトはありません。
        </EmptyState>
      ) : !hasUserProjects(shown) ? (
        <NoProjectsWelcome archived={archived.length} />
      ) : (
        <AllProjectsKanban />
      )}
    </div>
  );
}
