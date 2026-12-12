// ⌘K の「コンテナ」の節: ツールバーのプロジェクトの「Docker」の画面のサービス（本体とワークツリーの compose。この Mac のアプリの中だけ）と、
// 最近開いたもの（⌘K で開いたもの。もう消えたサービスは出さない）。登録は ./paletteSources.ts。
// ↵ はツールバーのアイコンと同じ所の「Docker」で、そのサービスの行までスクロールして光らせ（ログ・操作は開かない）、⌘↵ は「Docker」の画面だけの別ウィンドウで同じに開く
import { Container } from "lucide-react";
import type { DockerList } from "@shared/docker/types";
import type { Project } from "@shared/projects/types";
import { useQuery } from "@/foundation/ui/query";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import type { PaletteItem, PaletteSection } from "@/features/palette/ui";
import { openViewFromPalette, PlaceChip, ProjectMark, useProjects, useToolPanelPlace, useToolViewRecents, viewWindowOpener, type ToolViewOpenRequest } from "@/features/projects/ui";
import { dockerApi } from "./api/docker";
import { containerRecentRef, containerTargetOf, dockerServicesOf, findDockerService, type DockerServiceHit } from "./dockerPaletteModel";
import { serviceStatusText } from "./dockerView";
import { dockerView } from "./projectViews";

const EMPTY: PaletteSection = { items: [] };
const NO_IDS: readonly number[] = [];

/** サービスの 1 行（名前はサービスの名前。組の名前・イメージでも低く当てる。ワークツリーの compose ならそのチップ） */
function containerRow(project: Project, hit: DockerServiceHit, recent: boolean): PaletteItem {
  const { target, compose, service } = hit;
  const request: ToolViewOpenRequest = { kind: "dockerService", ...target };
  const worktree = compose.worktree_path;
  return {
    key: `container:${project.id}:${dockerServiceKey(hit)}`,
    label: service.name,
    text: service.name,
    hint: [compose.file ?? compose.project_name, serviceStatusText(service)].filter(Boolean).join(" · "),
    extras: [compose.project_name, service.image].filter((v): v is string => Boolean(v)),
    icon: <Container size={15} aria-hidden />,
    ...(worktree ? { chips: <PlaceChip projectId={project.id} worktree={worktree} /> } : {}),
    recent: containerRecentRef(project.id, target, worktree),
    run: () => openViewFromPalette(project.id, dockerView.id, request),
    openInWindow: viewWindowOpener(project, dockerView.id, { request }),
    ...(recent ? { recentOnly: true, hintMark: <ProjectMark project={project} /> } : {}),
  };
}

const dockerServiceKey = ({ target }: DockerServiceHit) => `${target.compose}:${target.service}`;

/**
 * ⌘K の「コンテナ」の節（enabled の間だけ、ツールバーのプロジェクトと、最近開いたコンテナのプロジェクトの Docker の一覧を読む。
 * 見出しに作業場所のチップは付けない（Docker の画面は本体とワークツリーの compose をまとめて出す）
 */
export function useContainerSection(enabled: boolean): PaletteSection {
  const on = enabled && inDesktopApp();
  const place = useToolPanelPlace();
  const recents = useToolViewRecents("container", on);
  const { projectsById } = useProjects();
  const ids = on ? [...new Set([...(place ? [place.project.id] : []), ...recents.flatMap((e) => (e.projectId === null ? [] : [e.projectId]))])] : NO_IDS;
  // 一覧はプロジェクトごとに読む（読めなければそのプロジェクトは空）。結果は ID と組にして、前の組の結果を出している間も取り違えない
  const { data: lists, loading } = useQuery(ids.length > 0 ? ["docker-palette-lists", ...ids] : null, () => Promise.all(ids.map(async (id) => [id, await dockerApi.dockerList(id).catch(() => null)] as const)), {
    keepPrevious: true,
  });
  if (!on) return EMPTY;
  const listOf = new Map<number, DockerList | null>(lists ?? []);
  const items = place ? dockerServicesOf(listOf.get(place.project.id)).map((hit) => containerRow(place.project, hit, false)) : [];
  const recentRows = recents.flatMap((e) => {
    const project = e.projectId === null ? undefined : projectsById.get(e.projectId);
    const target = containerTargetOf(e);
    const hit = project && target ? findDockerService(listOf.get(project.id), target) : null;
    return project && hit ? [containerRow(project, hit, true)] : [];
  });
  return { items: [...items, ...recentRows], loading: Boolean(place) && loading && !lists };
}
