import "./ProjectChip.css";
import type { ReactNode } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { useProjectTone } from "./projectColor";
import { href } from "@/foundation/ui/navigation/router";
import { ProjectMarkedName } from "./ProjectMark";

/**
 * プロジェクトのバッジ（プロジェクトの印 ProjectMark ＋ 名前 ＋ プロジェクトの色の薄い地。サイドバーの見出し・画面の見出しの名前と同じ出し方）。
 * 名前が切れるときは印を隠して名前に幅を回す。
 * linked: 押すとそのプロジェクトのカンバンを開く（チャットの見出しなど）。after: 名前の後ろに置くもの（作成先のチップの ▾ など）。title: 乗せたときの説明（省けば「プロジェクト: 名前」）
 */
export function ProjectChip({
  id,
  name,
  linked,
  className,
  title,
  after,
}: {
  id: number;
  name: string;
  linked?: boolean;
  className?: string;
  title?: string;
  after?: ReactNode;
}) {
  const tone = useProjectTone(id);
  const chip = (
    <span className={cx("project-chip", tone.className, className)} style={tone.style} title={title ?? `プロジェクト: ${name}`}>
      <ProjectMarkedName project={{ id, name }} nameClassName="project-chip-name" />
      {after}
    </span>
  );
  if (!linked) return chip;
  return (
    <a className="project-chip-link" href={href({ name: "project", id, tab: "board" })}>
      {chip}
    </a>
  );
}
