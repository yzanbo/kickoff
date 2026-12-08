import "./ProjectMark.css";
import { LayoutGrid, MessageCircle } from "lucide-react";
import { cx } from "@/foundation/ui/lib/cx";
import { COMMON_TONE, hueStyle, useProjectHue } from "./projectColor";
import { useIsCommonProject } from "./currentProject";
import { useProjectIconFace } from "./projectIcon";
import { ProjectIconView } from "./ProjectIconView";
import { useMarkFit } from "./markFit";

/**
 * プロジェクトの印（プロジェクトの色の角丸の四角に、名前の頭文字か自分で決めた文字。画像なら色を付けず画像だけ）。プロジェクトの色はこの印だけで出し、名前はどこでも普通の文字色にする
 * （サイドバーの見出し・画面の見出しの名前・バッジ・カンバンのレーン・切り替えのメニューで共通。横スライドの丸 `.workspace-dot` も同じ色）。
 * size: sm = 16px（バッジ・メニュー・レーン）/ md = 20px（見出し）。project がなければ全プロジェクトの印（灰色の四角に格子）、共通は灰色の四角に吹き出し
 */
export function ProjectMark({ project, size = "sm", className }: { project?: { id: number; name: string }; size?: "sm" | "md"; className?: string }) {
  const hue = useProjectHue(project?.id ?? 0);
  const common = useIsCommonProject(project?.id ?? 0);
  const face = useProjectIconFace(project ?? { id: 0, name: "" });
  if (common) {
    return (
      <span className={cx("project-mark", size, COMMON_TONE, className)} aria-hidden>
        <MessageCircle size={size === "md" ? 12 : 10} />
      </span>
    );
  }
  if (!project) {
    return (
      <span className={cx("project-mark", size, "all-projects", className)} aria-hidden>
        <LayoutGrid size={size === "md" ? 12 : 10} />
      </span>
    );
  }
  return (
    <span className={cx("project-mark", size, face.kind === "image" && "image", className)} style={hueStyle(hue)} aria-hidden>
      <ProjectIconView face={face} />
    </span>
  );
}

/**
 * 印 ＋ 名前（名前が「…」で切れるときだけ印を隠す。useMarkFit）。名前と並べるところはこれで描く（右クリックで出す・隠すを決める
 * サイドバーの見出しと画面の見出しの切り替えは除く）。nameClassName は省略できる名前の要素のクラス（overflow: hidden と text-overflow: ellipsis を持つ）
 */
export function ProjectMarkedName({ project, label, nameClassName }: { project: { id: number; name: string }; label?: string; nameClassName: string }) {
  const text = label ?? project.name;
  const nameRef = useMarkFit<HTMLSpanElement>(text);
  return (
    <>
      <ProjectMark project={project} />
      <span ref={nameRef} className={nameClassName}>
        {text}
      </span>
    </>
  );
}
