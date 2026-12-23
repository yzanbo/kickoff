import { TICK_RELATIVE, useNow } from "@/foundation/ui/hooks/useNow";
import { relativeTime, type RelativeStyle } from "@/foundation/ui/lib/time";

/** どれだけ前か（「5分前」）。時間とともに進める（描き直しをこの中だけに閉じる）。書式は relativeTime */
export function RelativeTime({ iso, style }: { iso: string; style?: RelativeStyle }) {
  const now = useNow(TICK_RELATIVE);
  return <>{relativeTime(iso, { style, now })}</>;
}
