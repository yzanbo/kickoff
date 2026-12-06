import { RefreshCw, X, type LucideIcon } from "lucide-react";
import { useEffect, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";
import { REFRESH_COMMAND_ID, useCommandShortcut, type CommandTarget } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { tipProps } from "./HoverTip";
import { refreshButtonProps, watchRefreshAnchor } from "./refreshKey";

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> & { ref?: Ref<HTMLButtonElement> };

/** ボタンの大きさ（xs 20px・sm 22px・lg 28px。省けば 26px） */
const ICON_BUTTON_SIZES = ["xs", "sm", "lg"] as const;
export type IconButtonSize = (typeof ICON_BUTTON_SIZES)[number];

interface IconProps {
  /** ボタンの大きさ（ICON_BUTTON_SIZES。ほかの大きさは className で width / height を上書きする） */
  size?: IconButtonSize;
  /** アイコンの大きさ（px） */
  iconSize?: number;
  /** 押している（オンの）印。乗せたときと同じ地にする */
  active?: boolean;
  iconClassName?: string;
  /** マウスを乗せたときの説明に添えるショートカットのキー（「⌘B」など。見出しの右に出す。キーの登録の一覧の操作なら command を渡す） */
  keys?: string;
  /**
   * キーのある操作（キーの登録の一覧の id か宣言。いくつか渡せば、いまキーのある初めのもの）。説明の見出しの右にいまのキーを添え、読み上げの aria-keyshortcuts にも入れる（押せないときは
   * 読み上げに入れない。keys を渡せばそちらを出す）。キーがなければ何も出さず、利用者がキーを付けたら、そのときから出る。
   * null はいまは出さない（押す操作が変わるボタン。読み込み中は「止める」になる再読み込みなど。ボタンを作り直してピントを失わないよう、undefined と分ける）
   */
  command?: CommandTarget | null;
  /** アイコンの後ろに添えるバッジ（閉じたパネルの開いているタブの数など。見た目はバッジのクラスが決める） */
  badge?: ReactNode;
}

/**
 * アイコンだけのボタン。label は読み上げ（aria-label）と、マウスを乗せたときの説明（アプリ全体の HoverTip。OS の title より早く出る）に使う。
 * 説明だけ変えたいとき（ショートカットを添えるなど）は title を渡す（「名前（説明）」なら見出しと説明に分ける。tipProps）。
 * title 属性は空にして、外側の要素の title が重ねて出ないようにする（説明が 2 つ出ないように）
 */
export function IconButton({ command, ...rest }: IconButtonProps) {
  // キーを読む（変えたら描き直す）のは、操作の id のあるボタンだけ
  return command === undefined ? <PlainIconButton {...rest} /> : <CommandIconButton {...rest} command={command} />;
}

type IconButtonProps = ButtonProps & IconProps & { icon: LucideIcon; label: string };

/** 操作の id のあるボタン（いまのキーを説明と読み上げに添える） */
function CommandIconButton({ command, keys, ...rest }: Omit<IconButtonProps, "command"> & { command: CommandTarget | null }) {
  const shortcut = useCommandShortcut(command ?? "");
  return <PlainIconButton {...rest} keys={keys ?? shortcut?.label} aria-keyshortcuts={(!rest.disabled && shortcut?.aria) || undefined} />;
}

function PlainIconButton({ icon: Icon, label, title, keys, size, iconSize = 14, active, iconClassName, badge, className, ...rest }: Omit<IconButtonProps, "command">) {
  return (
    <button className={cx("icon-button", className)} data-size={size} data-active={active || undefined} aria-label={label} title="" {...tipProps(title ?? label, keys)} {...rest}>
      <Icon size={iconSize} className={iconClassName} />
      {badge}
    </button>
  );
}

/** 閉じるボタン */
export function CloseButton({ label = "閉じる", ...rest }: ButtonProps & IconProps & { label?: string }) {
  return <IconButton icon={X} label={label} {...rest} />;
}

/** 取り直すボタン。取得中は回して、押せなくする。ピントのある範囲にあれば ⌘R でも押せる（refreshKey.ts。説明にキーを添える） */
export function RefreshButton({ busy, ...rest }: ButtonProps & IconProps & { label: string; busy: boolean }) {
  useEffect(watchRefreshAnchor, []);
  return <IconButton icon={RefreshCw} iconClassName={busy ? "spin" : undefined} disabled={busy} aria-busy={busy || undefined} command={REFRESH_COMMAND_ID} {...refreshButtonProps} {...rest} />;
}
