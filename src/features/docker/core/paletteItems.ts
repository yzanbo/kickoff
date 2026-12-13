// AI の探すツール（palette の search_kickoff）と画面を開くツール（open_tool_view）に渡す、Docker の画面のサービス（コンテナ）。
// 一覧は「Docker」の画面と同じもの（DockerLister の覚えを使う）。item はサービスの名前で、同じ名前が複数の compose にあれば「名前@組の名前」
import path from "node:path";
import type { PaletteAiItems, PaletteChatPlace } from "@/features/palette/core/index";
import type { DockerCompose, DockerList, DockerServiceInfo } from "@shared/docker/types";
import { DOCKER_VIEW_NAME } from "@shared/docker/viewNames";
import type { Project } from "@shared/projects/types";

interface ServiceHit {
  compose: DockerCompose;
  service: DockerServiceInfo;
}

/** 一覧のサービス（エンジンが動いていなければ空） */
const servicesOf = (list: DockerList): ServiceHit[] => (list.engine === "ok" ? list.composes.flatMap((compose) => compose.services.map((service) => ({ compose, service }))) : []);

/** AI が指すときの値（組の名前があれば「名前@組」。組の名前が読めない compose はサービスの名前だけ） */
const itemOf = (hit: ServiceHit): string => (hit.compose.project_name ? `${hit.service.name}@${hit.compose.project_name}` : hit.service.name);

/** 行に添える文（組・作業場所・動いているか） */
function hintOf(hit: ServiceHit): string {
  const { compose, service } = hit;
  const place = compose.worktree_path ? `ワークツリー ${compose.branch ?? path.basename(compose.worktree_path)}` : "本体";
  return ["Docker", compose.project_name ?? compose.file, place, service.running > 0 ? "動いている" : "止まっている"].filter(Boolean).join("・");
}

/**
 * AI の渡した値のサービス（「名前」か「名前@組」）。同じ名前が複数あれば、チャットの作業場所の compose → 本体の compose の順に選ぶ。
 * それでも決まらなければ、指し直す値を添えて断る
 */
export function pickDockerService(list: DockerList, place: Pick<PaletteChatPlace, "worktree">, given: string): ServiceHit {
  const at = given.lastIndexOf("@");
  const name = at > 0 ? given.slice(0, at) : given;
  const group = at > 0 ? given.slice(at + 1) : null;
  const all = servicesOf(list);
  const found = all.filter((h) => h.service.name === name && (group === null || h.compose.project_name === group));
  const preferred = [found.filter((h) => h.compose.worktree_path === place.worktree), found.filter((h) => h.compose.worktree_path === null), found].find((list) => list.length > 0) ?? [];
  if (preferred.length === 1) return preferred[0];
  if (preferred.length > 1) throw new Error(`Docker のサービス「${given}」が複数あります（${preferred.map(itemOf).join("、")} のどれかで指す）`);
  if (list.engine !== "ok") throw new Error("Docker のエンジンが動いていないので、サービスを選べません（item を省いて画面だけを開く）");
  throw new Error(`Docker の画面に「${given}」というサービスはありません（compose のサービスの名前か「名前@組の名前」。search_kickoff で探せる）`);
}

/** palette に登録するもの（一覧は「Docker」の画面と同じ読み方。プロジェクトは呼ぶたびに引く） */
export function dockerAiItems(d: { list(project: Project): Promise<DockerList>; project(id: number): Project | undefined }): PaletteAiItems {
  const listOf = (place: PaletteChatPlace) => {
    const project = d.project(place.projectId);
    if (!project) throw new Error("このチャットのプロジェクトが見つかりません");
    return d.list(project);
  };
  return {
    view: DOCKER_VIEW_NAME.id,
    help: "compose のサービスの名前（同じ名前が複数の compose にあれば「名前@組の名前」）。そのサービスの行までスクロールして光らせる（ログ・操作は開かない）",
    search: {
      kind: "コンテナ",
      list: async (place) => servicesOf(await listOf(place)).map((hit) => ({ label: hit.service.name, extras: [hit.compose.project_name, hit.service.image].filter((v): v is string => Boolean(v)), hint: hintOf(hit), item: itemOf(hit) })),
    },
    async resolve(place, item) {
      const hit = pickDockerService(await listOf(place), place, item);
      return { item: { kind: "container", compose: hit.compose.key, service: hit.service.name, worktree: hit.compose.worktree_path }, label: `コンテナ「${hit.service.name}」` };
    },
  };
}
