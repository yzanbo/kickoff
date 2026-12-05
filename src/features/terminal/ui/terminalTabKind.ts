// ターミナルのタブの種類（フッター）。ui/contributes.ts が panelTabs に入れる
import { SquareTerminal } from "lucide-react";
import { terminalsApi } from "./api/terminals";
import { nativeTerminal } from "./native";
import { defineTabKind, terminalTab, terminalTitle } from "@/features/panel/ui";
import { claimTerminal } from "./terminalOwner";
import { confirmStopShell } from "./confirmStop";
import { TerminalPage, type TerminalTab } from "./terminalTabPage";

export const terminalTabKind = defineTabKind<TerminalTab>({
  id: "terminal",
  icon: SquareTerminal,
  label: terminalTitle,
  hint: (t) => (t.command ? `${t.command}\n${t.cwd}` : t.cwd),
  projectOf: (t) => t.projectId,
  // 動いているコマンド（開発サーバーなど）があれば、一緒に止まることを聞く（× と ⌘W で同じ）
  confirmClose: (t) => confirmStopShell(t.key, terminalTitle(t)),
  // シェルを止める（コアの API。もう終わっていれば 404 なので、失敗は捨てる）
  dispose: (t) => void (nativeTerminal() && terminalsApi.closeTerminal(t.key).catch(() => {})),
  // 開き直すときは同じフォルダの新しいシェル（キーを替えて、止めている途中の前のシェルにつながないように）。決まったコマンドのタブは流し直さない
  restore: ({ key: _key, kind: _kind, ...target }) => (target.command ? null : terminalTab(target)),
  // 同じシェルに別ウィンドウからつなぎ直す（移すときはシェルを止めない。popOutTab の keep）
  popout: (t, panel) => {
    const { key, kind: _kind, ...target } = t;
    return { route: { kind: "terminal", panel, key, ...target }, title: `${terminalTitle(t)} — ターミナル` };
  },
  // ツールパネルを受け取ったウィンドウがシェルの持ち主になる（渡した側を閉じてもシェルを止めさせない）
  onMoveToWindow: (t) => claimTerminal(t.key),
  Page: TerminalPage,
});
