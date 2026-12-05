// ターミナルを閉じる前の確かめ: シェルのほかに動いているコマンド（開発サーバーなど）があれば、一緒に止まることを聞く
// （タブの ×・⌘W・右クリックの「タブを閉じる」と、別ウィンドウの ✕・⌘W で同じに聞く）
import { confirm } from "@/foundation/ui/kit/ask";
import { terminalsApi } from "./api/terminals";
import { nativeTerminal } from "./native";

/** 確かめに出すコマンドの長さ（決まったコマンドのタブは長い 1 行のこともある） */
const SHOWN_CHARS = 60;

/** 確かめに出すコマンド（最初の行だけ。長ければ省く） */
export function shownCommand(command: string): string {
  const line = command.trim().split("\n")[0];
  return line.length > SHOWN_CHARS ? `${line.slice(0, SHOWN_CHARS)}…` : line;
}

/**
 * そのシェルを閉じてよいか。動いているコマンドがなければ聞かずに true。確かめられないとき（シェルがもうない・コアが応えない）も true
 * （閉じるのを止めると、終わったタブを閉じられなくなるため）
 */
export async function confirmStopShell(key: string, title: string): Promise<boolean> {
  if (!nativeTerminal()) return true;
  const running = await terminalsApi.runningCommand(key).then(
    (r) => r.command,
    () => null,
  );
  if (running === null) return true;
  const ok = await confirm({ title: `「${shownCommand(running)}」が動いています`, message: `${title} を閉じると、このコマンドも止まります。`, confirmLabel: "閉じる", danger: true });
  return ok !== null;
}
