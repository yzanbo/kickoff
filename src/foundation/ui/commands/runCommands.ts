// どこでも効くキーと ⌘K の操作を走らせる: いまのウィンドウの文脈・殻の keydown の判定（runCommandKey）・⌘K とボタンからの実行。
// 項目の宣言といまのキーは commands.ts、別ウィンドウから本体へ頼むのは mainWindowRequests.ts
import { IS_MAC, type KeyInput } from "@/foundation/ui/lib/keys";
import { dialogOpen } from "@/foundation/ui/lib/overlays";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { parse, routeProjectId } from "@/foundation/ui/navigation/router";
import { commands, entryOf, isCommand, matchedKeyOf, readKeyOverrides, type Command, type CommandContext, type PaletteTarget, type KeyEntry } from "./commands";
import { digitOf, type KeyCombo } from "./keyCombo";
import { mainRequestOf, runInMainWindow, type MainCommandRequest } from "./mainWindowRequests";

/** そのウィンドウで、いま走らせてよいか */
export function allowed(command: Command, ctx: CommandContext): boolean {
  const windows = command.windows ?? "main";
  return (windows === "both" || windows === ctx.window) && (command.when?.(ctx) ?? true);
}

/** いまのウィンドウの文脈（メインのウィンドウはいまの画面とそのプロジェクト） */
export function commandContext(window: "main" | "popout" = isPopoutWindow() ? "popout" : "main", event?: KeyboardEvent): CommandContext {
  const route = window === "main" ? parse(location.hash) : null;
  return { window, route, projectId: route ? routeProjectId(route) : null, dialogOpen, ...(event ? { event } : {}) };
}

/** 開いているダイアログの後ろの画面の操作か（キーでは走らせない。ダイアログの上でも効くものは overDialog） */
export const behindDialog = (command: Command, ctx: CommandContext): boolean => command.overDialog !== true && ctx.dialogOpen?.() === true;

/**
 * キーの知らせに合うどこでも効くキーを、一覧の順に 1 つ走らせる（capture の段階では capture の項目だけ、ふだんの段階ではそれ以外）。
 * 走らせて run が false を返さなければ true（呼んだ側がキーを奪う）。別ウィンドウでどれも走らなければ、合った fromPopout の項目を本体に頼んで true
 * （同じキーのほかの項目がこのウィンドウで走れば、そちらが先）
 */
export function runCommandKey(
  e: KeyInput & { defaultPrevented: boolean },
  ctx: CommandContext,
  phase: "capture" | "bubble",
  list: readonly KeyEntry[] = commands.items(),
  mac = IS_MAC,
  toMain: (request: MainCommandRequest) => void = runInMainWindow,
): boolean {
  // 変えたキーは知らせ 1 つにつき 1 回だけ読む
  const overrides = readKeyOverrides();
  return runFirstMatch(
    list,
    ctx,
    (command) => {
      if (Boolean(command.capture) !== (phase === "capture") || (e.defaultPrevented && !command.evenIfHandled)) return undefined;
      return matchedKeyOf(e, command, mac, overrides);
    },
    toMain,
  );
}

/**
 * 押したキーに合うどこでも効く操作を、一覧の順に 1 つ走らせる（match は合ったいまのキーを返す。runCommandKey と 2 回押すキー（keySequences.ts）が同じ決まりで走らせる）。
 * 走らせて run が false を返さなければ true。別ウィンドウでどれも走らなければ、合った fromPopout の項目を本体に頼んで true。
 * ダイアログの後ろの画面の操作は、走らせも本体に頼みもしない（キーも奪わない: ダイアログの中の欄・部品が使う）
 */
export function runFirstMatch(
  list: readonly KeyEntry[],
  ctx: CommandContext,
  match: (command: Command) => KeyCombo | undefined,
  toMain: (request: MainCommandRequest) => void = runInMainWindow,
): boolean {
  let forward: MainCommandRequest | undefined;
  for (const command of list) {
    if (!isCommand(command)) continue;
    const combo = match(command);
    if (combo === undefined || behindDialog(command, ctx)) continue;
    const runCtx = command.digits ? { ...ctx, digit: digitOf(combo) } : ctx;
    if (allowed(command, ctx) && command.run(runCtx) !== false) return true;
    forward ??= mainRequestOf(command, runCtx);
  }
  if (forward === undefined) return false;
  toMain(forward);
  return true;
}

/** ⌘K に出すコマンドと、その相手（paletteTarget・paletteTargets を持つコマンドだけ） */
interface PaletteCommand {
  readonly command: Command;
  readonly target?: PaletteTarget;
}

/** そのウィンドウでキーを押して動くか（そのウィンドウで走らせてよいか、別ウィンドウから本体に頼む項目。⌘K の操作の行も同じに動く） */
const reachable = (command: Command, ctx: CommandContext): boolean => allowed(command, ctx) || mainRequestOf(command, ctx) !== undefined;

/**
 * ⌘K に出すコマンド（group があり、いまのウィンドウでキーを押して動くもの。一覧の順。別ウィンドウでは本体に頼む項目も出し、
 * 本体の部分の開閉のように何もしないものは出さない）。相手を持つコマンドは相手を読み、相手がなければ出さない（相手はピントで決まるので、⌘K がピントを取る前に読む）
 */
export const paletteCommands = (ctx: CommandContext = commandContext()): PaletteCommand[] =>
  commands.items().flatMap((c): PaletteCommand[] => {
    if (!isCommand(c) || c.group === undefined || !reachable(c, ctx)) return [];
    if (c.paletteTargets) return c.paletteTargets(ctx).map((target) => ({ command: c, target }));
    if (c.paletteTarget === undefined) return [{ command: c }];
    const target = c.paletteTarget(ctx);
    return target === null ? [] : [{ command: c, target }];
  });

/** そのコマンドを走らせる（⌘K・ボタンから。走らせたら true。別ウィンドウで走らせられない fromPopout の項目は、本体に頼んで true） */
export function runCommand(id: string, ctx: Partial<CommandContext> = {}, toMain: (request: MainCommandRequest) => void = runInMainWindow): boolean {
  const command = entryOf(id);
  // 渡されていない所は、いまのウィンドウの文脈で埋める
  const { window, route, projectId } = ctx;
  const full = window !== undefined && route !== undefined && projectId !== undefined ? { ...ctx, window, route, projectId } : { ...commandContext(window), ...ctx };
  if (!command || !isCommand(command)) return false;
  if (allowed(command, full) && command.run(full) !== false) return true;
  const request = mainRequestOf(command, full);
  if (request) toMain(request);
  return request !== undefined;
}

/**
 * ほかから届いた頼みを、押したキーと同じ決まりで走らせる（アプリのメニューの項目。画面が使わなかったキーもメニューに届く・別ウィンドウで押した本体の項目）:
 * ダイアログの後ろの画面の操作は走らせない（⌘K の行・ボタンは、選んだものなので runCommand）
 */
export function runRequested(id: string, ctx: CommandContext = commandContext()): void {
  const command = entryOf(id);
  if (command && isCommand(command) && !behindDialog(command, ctx)) runCommand(id, ctx);
}
