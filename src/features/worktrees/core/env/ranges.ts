// ポートの範囲（ワークツリーごとに 100 個ずつの番号のまとまり）の選び方と、範囲の中の番号の並べ方（純粋な関数）
import { WORKTREE_RANGE_FIRST, WORKTREE_RANGE_LAST, WORKTREE_RANGE_SIZE, type WorktreePortSlot } from "@shared/worktrees/envTypes";

/** 番号が入る範囲の先頭 */
export const rangeOf = (port: number) => Math.floor(port / WORKTREE_RANGE_SIZE) * WORKTREE_RANGE_SIZE;

/**
 * 空いている一番小さい範囲（なければ null）。taken はほかのワークツリーに渡してある範囲、listening はいま待ち受けている番号
 * （Docker の外のプロセスも含む。範囲の中に 1 つでもあれば飛ばす）
 */
export function pickRange(taken: ReadonlySet<number>, listening: readonly number[]): number | null {
  const busy = new Set(listening.map(rangeOf));
  for (let start = WORKTREE_RANGE_FIRST; start <= WORKTREE_RANGE_LAST; start += WORKTREE_RANGE_SIZE) {
    if (!taken.has(start) && !busy.has(start)) return start;
  }
  return null;
}

/** 番号を割り当てたい Docker の公開ポート（compose のフォルダ → サービス名 → コンテナ側の番号の順に並べて渡す） */
export type DockerSlotWant = Pick<WorktreePortSlot, "compose_dir" | "service" | "target" | "protocol" | "original">;

/** 同じ公開ポートかを比べる印 */
const slotKey = (s: Pick<WorktreePortSlot, "kind" | "compose_dir" | "service" | "target" | "protocol">) =>
  s.kind === "dev" ? "dev" : `docker:${s.compose_dir}:${s.service}:${s.target}/${s.protocol ?? "tcp"}`;

/** Docker の公開ポートの並び（compose のフォルダ → サービス名 → コンテナ側の番号 → プロトコル） */
function compareDockerWants(a: DockerSlotWant, b: DockerSlotWant): number {
  return (
    (a.compose_dir ?? "").localeCompare(b.compose_dir ?? "") ||
    (a.service ?? "").localeCompare(b.service ?? "") ||
    (a.target ?? 0) - (b.target ?? 0) ||
    (a.protocol ?? "").localeCompare(b.protocol ?? "")
  );
}

/**
 * 範囲の中の番号を割り当てる: +00 はいつも開発サーバー、+01 から先は Docker の公開ポートを並び順に。
 * 前に割り当てたもの（existing）は同じ番号のまま（本体の番号 original だけ今のものにする）、新しく増えたものには空いている次の番号を渡す（compose から消えたものの番号も空いている）。
 * 範囲に収まらなかったものは overflow で返す
 */
export function assignSlots(start: number, existing: readonly WorktreePortSlot[], wants: readonly DockerSlotWant[]): { slots: WorktreePortSlot[]; overflow: DockerSlotWant[] } {
  const before = new Map(existing.filter((s) => s.port >= start + 1 && s.port < start + WORKTREE_RANGE_SIZE).map((s) => [slotKey(s), s]));
  // 今も使うものの番号だけを埋まっているものにする（compose から消えたものの番号は、増えたものに渡してよい）
  const wanted = new Set(wants.map((w) => slotKey({ kind: "docker", ...w })));
  const used = new Set<number>([start, ...[...before.entries()].filter(([key]) => wanted.has(key)).map(([, s]) => s.port)]);
  const slots: WorktreePortSlot[] = [{ kind: "dev", compose_dir: null, service: null, target: null, protocol: null, original: null, port: start }];
  const overflow: DockerSlotWant[] = [];
  let next = start + 1;
  for (const want of [...wants].sort(compareDockerWants)) {
    const kept = before.get(slotKey({ kind: "docker", ...want }));
    if (kept) {
      slots.push({ ...kept, original: want.original });
      continue;
    }
    while (used.has(next)) next++;
    if (next >= start + WORKTREE_RANGE_SIZE) {
      overflow.push(want);
      continue;
    }
    used.add(next);
    slots.push({ kind: "docker", ...want, port: next });
  }
  return { slots: slots.sort((a, b) => a.port - b.port), overflow };
}
