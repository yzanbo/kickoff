import { useState } from "react";
import type { HeldModifiers } from "@/foundation/ui/commands";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { nextHeld } from "./messageFieldModel";

/**
 * 押している修飾キー（「いま」「あとで」のキーで使われるボタンを、そのキーの修飾キーを押している間だけ光らせる）。
 * 欄の keydown / keyup に track を渡す。修飾キーを全部離した（欄の外でも）・Kickoff が後ろに回った・欄からピントが出た（clear）ら消える。
 * 欄の外の知らせは、押している間に離したときだけ見る（欄の外で押し始めたキーでは光らせない）
 */
export function useHeldModifiers(): { held: HeldModifiers | null; track: (e: HeldModifiers) => void; clear: () => void } {
  const [held, setHeld] = useState<HeldModifiers | null>(null);
  const track = (e: HeldModifiers) => setHeld((prev) => nextHeld(prev, e));
  const clear = () => setHeld(null);
  useWindowEvent("keyup", (e) => setHeld((prev) => (prev === null ? null : nextHeld(prev, e))));
  useWindowEvent("blur", clear);
  return { held, track, clear };
}
