// 全 Docker の画面の計算（欄の並び・いちばん下の欄のプロジェクト・欄の開閉と開いたログの覚え方・Kickoff の外のコンテナの行の文と印・ログを渡す文の頭・片付けの確かめの文・数とポートの文。純粋）
import type { DockerHostPort, DockerMark, DockerOutsideAction, DockerOutsideContainer, DockerOverview, DockerProjectCount } from "@shared/docker/types";
import { DOCKER_MARK_LABELS } from "@shared/docker/types";
import { COMMON_PROJECT_LABEL, isCommonProject, isUserProject, type ProjectKind } from "@shared/projects/kinds";
import { isRecord } from "@shared/foundation/record";
import { projectSection, type AllViewSectionBase } from "@/features/projects/ui";

/** 欄の開閉を覚える場所（右サイドバーの Docker とは別。欄の並びが違うため） */
export const ALL_DOCKER_FOLD_PLACE = "allDocker";

/** 欄の見出しと、行ごとに付ける札（どのプロジェクトにも入らないことを、欄を畳んでも行だけで分かるように） */
export const MAC_SECTION_TITLE = "Mac 全体";
export const OUTSIDE_SECTION_TITLE = "どのプロジェクトにも入らないコンテナ";
export const OUTSIDE_TAG = "Kickoff の外";
/** いちばん下の欄の見出し（どちらもプロジェクトの欄を作らないので、コンテナのあるものだけをここにまとめる） */
export const REST_SECTION_TITLE = `アーカイブしたプロジェクトと${COMMON_PROJECT_LABEL}`;

/** いちばん下の欄に小見出しで並べるプロジェクト（共通の名前は「共通」） */
export interface RestProject {
  id: number;
  name: string;
}

/**
 * 全 Docker の画面の欄 1 つ（開閉の覚えのキーは mac・outside・rest とプロジェクトの欄。上の 2 つは初めから開き、プロジェクトといちばん下は閉じる
 * = 開くまで compose を聞かない）
 */
export type AllDockerSection = AllViewSectionBase & ({ kind: "mac" } | { kind: "outside" } | { kind: "project"; projectId: number } | { kind: "rest"; projects: RestProject[] });

/**
 * 欄の並び: いちばん上に Mac 全体、その下に Kickoff の外、その下にプロジェクトを渡した順で（サイドバーと同じ並び。共通・アーカイブしたものは置く側が外して渡す）。
 * いちばん下にアーカイブしたプロジェクトと共通（rest。restProjects。なければ欄を出さない）
 */
export function allDockerSections(projects: readonly { id: number; name: string }[], rest: readonly RestProject[]): AllDockerSection[] {
  return [
    { kind: "mac", foldKey: "mac", title: MAC_SECTION_TITLE, defaultOpen: true },
    { kind: "outside", foldKey: "outside", title: OUTSIDE_SECTION_TITLE, defaultOpen: true },
    ...projects.map((p): AllDockerSection => ({ kind: "project", ...projectSection(p) })),
    ...(rest.length > 0 ? [{ kind: "rest" as const, foldKey: "rest", title: REST_SECTION_TITLE, defaultOpen: false, projects: [...rest] }] : []),
  ];
}

/**
 * いちばん下の欄に入れるプロジェクト: 共通とアーカイブしたプロジェクトのうち、コンテナのあるもの（持ち主の決め方はプロジェクトの欄と同じで、数は全 Docker の様子の projects。
 * 共通のチャットの AI が共通の作業フォルダで立ち上げたもの・アーカイブする前に動かしたものを止められるように）。共通を先に、アーカイブしたものは名前の順（サイドバーと同じ）
 */
export function restProjects(all: readonly { id: number; name: string; kind: ProjectKind | null; archived_at: string | null }[], counts: readonly DockerProjectCount[]): RestProject[] {
  const has = new Set(counts.filter((c) => c.total > 0).map((c) => c.project_id));
  const common = all.filter((p) => isCommonProject(p) && has.has(p.id)).map((p) => ({ id: p.id, name: COMMON_PROJECT_LABEL }));
  const archived = all
    .filter((p) => isUserProject(p) && p.archived_at !== null && has.has(p.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({ id: p.id, name: p.name }));
  return [...common, ...archived];
}

/** いくつかのプロジェクトのコンテナの数を足す（いちばん下の欄の見出しに添える数） */
export function sumCounts(ids: readonly number[], counts: readonly DockerProjectCount[]): Pick<DockerProjectCount, "running" | "total"> {
  const picked = counts.filter((c) => ids.includes(c.project_id));
  return { running: picked.reduce((n, c) => n + c.running, 0), total: picked.reduce((n, c) => n + c.total, 0) };
}

/** 右に開いたログ（プロジェクトの compose と開いたときの札（null は全部）か、Kickoff の外のコンテナ 1 つ。画面の保存に覚える） */
export type AllDockerSelection = { kind: "compose"; projectId: number; compose: string; chips: string[] | null } | { kind: "outside"; container: string };

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** 覚えた開いたログを読む（compose の見出しのキーはどんな文字も入るので JSON。読めなければ null） */
export function parseAllDockerSelected(text: string): AllDockerSelection | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(v)) return null;
  if (v.kind === "outside" && typeof v.container === "string" && /^[0-9a-f]{12,64}$/.test(v.container)) return { kind: "outside", container: v.container };
  if (v.kind === "compose" && Number.isInteger(v.projectId) && typeof v.compose === "string" && v.compose && (v.chips === null || isStrings(v.chips)))
    return { kind: "compose", projectId: v.projectId as number, compose: v.compose, chips: v.chips };
  return null;
}

/** 開いたログを保存の形にする */
export const allDockerSelectedText = (s: AllDockerSelection): string => JSON.stringify(s);

/**
 * 覚えたログを今も開けるか: compose は持ち主のプロジェクトがあるか（compose がなくなった・エンジンが止まったはログの画面が知らせる）、
 * 外のコンテナは様子に今もあるか（outside が null = 様子を読む前は開いておき、ログの画面が読み込み中と出す。片付けた・プロジェクトのものになったら閉じる）
 */
export function isLiveSelection(s: AllDockerSelection, hasProject: (id: number) => boolean, outside: readonly Pick<DockerOutsideContainer, "id">[] | null): boolean {
  if (s.kind === "compose") return hasProject(s.projectId);
  return outside === null || outside.some((c) => c.id === s.container);
}

/** Mac 全体の数の文（「動いているコンテナ 3 個（全部で 7 個）」） */
export const macCountText = (o: Pick<DockerOverview, "running" | "total">) => `動いているコンテナ ${o.running} 個（全部で ${o.total} 個）`;

/** プロジェクトの欄の見出しに添える数（動いていれば「2 個動いている」、止まったものだけなら「3 個（止まっている）」、なければ空） */
export function projectCountText(count: Pick<DockerProjectCount, "running" | "total"> | undefined): string {
  if (!count || count.total === 0) return "";
  return count.running > 0 ? `${count.running} 個動いている` : `${count.total} 個（止まっている）`;
}

/** ポートの持ち主の文（プロジェクトの名前か「Kickoff の外」。名前の分からないプロジェクト = アーカイブしたものなどは「ほかのプロジェクト」） */
export function portOwnerText(port: Pick<DockerHostPort, "project_id">, names: ReadonlyMap<number, string>): string {
  if (port.project_id === null) return OUTSIDE_TAG;
  return names.get(port.project_id) ?? "ほかのプロジェクト";
}

/** 1 つのコンテナの印（プロジェクトのサービスの行の印と同じ決まり。コアの serviceMark に 1 つだけ渡したときと同じ） */
export function outsideMark(c: Pick<DockerOutsideContainer, "state" | "exit_code" | "health">): DockerMark {
  if (c.state === "paused") return "paused";
  if (c.state === "restarting" || c.state === "removing" || c.health === "starting") return "starting";
  if (c.health === "unhealthy" || c.state === "dead") return "failed";
  if (c.state === "running") return "running";
  if (c.state === "exited" && c.exit_code !== null && c.exit_code !== 0) return "failed";
  if (c.state === "created") return "created";
  return "stopped";
}

/** 行の様子の文（「動いている」「止まっている（exit 1）」「unhealthy」） */
export function outsideStatusText(c: Pick<DockerOutsideContainer, "state" | "exit_code" | "health">): string {
  const mark = outsideMark(c);
  if (mark === "failed") return c.health === "unhealthy" ? "unhealthy" : `止まっている（exit ${c.exit_code ?? "?"}）`;
  return DOCKER_MARK_LABELS[mark];
}

/** 何のコンテナか（compose で作ったなら作ったフォルダ、フォルダが分からなければ組の名前、compose なしなら docker run） */
export function outsideOrigin(c: Pick<DockerOutsideContainer, "compose_project" | "compose_dir">): { kind: "dir"; path: string } | { kind: "text"; text: string } {
  if (c.compose_dir) return { kind: "dir", path: c.compose_dir };
  if (c.compose_project) return { kind: "text", text: `compose（組 ${c.compose_project}）` };
  return { kind: "text", text: "docker run（compose なし）" };
}

/** ログを共通のチャットに渡す文の頭のどこのログか（「Kickoff の外のコンテナ・/w/else」。作った所は outsideOrigin） */
export function outsideLogWhere(c: Pick<DockerOutsideContainer, "compose_project" | "compose_dir">): string {
  const origin = outsideOrigin(c);
  return `${OUTSIDE_TAG}のコンテナ・${origin.kind === "dir" ? origin.path : origin.text}`;
}

/** Mac に出しているポート（重ねない・番号の順） */
export const outsidePorts = (c: Pick<DockerOutsideContainer, "ports">) => [...new Set(c.ports.map((p) => p.host_port))].sort((a, b) => a - b);

/** 片付けの確かめの文（どのプロジェクトにも入らないこと・データを消さないこと。動いていれば止めてから消すことも） */
export function outsideRemoveMessage(c: Pick<DockerOutsideContainer, "name" | "state">): string {
  const live = c.state === "running" || c.state === "paused" || c.state === "restarting";
  return [
    `コンテナ「${c.name}」を消します${live ? "（動いているので、止めてから消します）" : ""}。`,
    "Kickoff のどのプロジェクトにも入らないコンテナです。ほかのアプリや道具が作ったものかもしれません。",
    "名前付きのボリューム（データ）は消しません。",
  ].join("\n");
}

/** 失敗の見出し（行の下に残す） */
const OUTSIDE_FAILURE_TITLES: Record<DockerOutsideAction, string> = {
  start: "起動できませんでした",
  stop: "止められませんでした",
  restart: "再起動できませんでした",
  remove: "片付けられませんでした",
};
export const outsideFailureTitle = (action: DockerOutsideAction) => OUTSIDE_FAILURE_TITLES[action];
