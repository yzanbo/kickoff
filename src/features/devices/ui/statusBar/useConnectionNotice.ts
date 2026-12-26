import { useState } from "react";
import { useTimeout } from "@/foundation/ui/hooks/useTimeout";
import type { ConnectionState } from "@/foundation/ui/api/serverConnection";

/** つながらないまま、これだけ経ったらチップを出す（起動の直後・一瞬の切断で毎回ちらつかないように） */
const NOTICE_DELAY_MS = 2000;

/**
 * ステータスバーにサーバーとの接続のチップを出すか。つながっている間は出さない。つなぎ直し中（connecting）は、
 * つながらないまま NOTICE_DELAY_MS 経ってから出し、切れた（closed）ときはすぐ出す。一度出したら、つながるまで出したまま
 * （closed と connecting を行き来しても消えたり出たりしない）
 */
export function useConnectionNotice(state: ConnectionState): boolean {
  const down = state !== "open";
  const [late, setLate] = useState(false);
  if (late && !down) setLate(false);
  useTimeout(() => setLate(true), down ? NOTICE_DELAY_MS : null);
  return down && (late || state === "closed");
}
