import { isNarrowPair } from "@shared/projects/icon";
import { cx } from "@/foundation/ui/lib/cx";
import { useProjectIconFace } from "./projectIcon";
import type { ProjectIconFace } from "./projectIconModel";

/**
 * 印の中身を描く（頭文字・文字は字、画像は親いっぱいの img）。大きさは親（印・横スライドの丸）が決め、ここでは変えない。
 * 半角 2 文字のときだけ字を 1px 小さくして四角に収める。画像は親の角丸に合わせて切る（親は position を持つ）
 */
export function ProjectIconView({ face }: { face: ProjectIconFace }) {
  if (face.kind === "image") return <img className="project-icon-image" src={face.url} alt="" draggable={false} />;
  return <span className={cx("project-icon-letters", isNarrowPair(face.text) && "pair")}>{face.text}</span>;
}

/** プロジェクトの印の中身（一覧の最新のアイコンで描く。横スライドの丸など、印の四角の外で中身だけを置くところ） */
export function ProjectIcon({ project }: { project: { id: number; name: string } }) {
  return <ProjectIconView face={useProjectIconFace(project)} />;
}
