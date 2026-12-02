import "./DockerMarkGlyph.css";
import type { DockerMark } from "@shared/docker/types";
import { DOCKER_MARK_LABELS } from "@shared/docker/types";
import { cx } from "@/foundation/ui/lib/cx";
import { MARK_GLYPHS } from "./dockerView";

/** 行の印（● ○ ✕ ◌ ⏸ ◇。乗せると言葉。サービスの行と全 Docker の Kickoff の外のコンテナの行） */
export function DockerMarkGlyph({ mark }: { mark: DockerMark }) {
  return (
    <span className={cx("docker-mark", `mark-${mark}`)} aria-label={DOCKER_MARK_LABELS[mark]} data-tip={DOCKER_MARK_LABELS[mark]}>
      {MARK_GLYPHS[mark]}
    </span>
  );
}
