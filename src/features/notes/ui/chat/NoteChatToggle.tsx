import "./NoteChatToggle.css";
import { Check, ChevronDown, MessageSquare, MessageSquareOff } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { cx } from "@/foundation/ui/lib/cx";

/** ノートのチャットの見え方: 欄を開く / チャット表示のみ（閉じて下の入力欄だけ出す）/ 非表示（入力欄も出さない） */
type NoteChatShow = "open" | "quick" | "hidden";

const SHOW_ITEMS: { value: NoteChatShow; label: string; title: string }[] = [
  { value: "open", label: "会話を開く", title: "本文の横（か下）にノートのチャットの欄を開き、これまでのやり取りを見ながら話す" },
  { value: "quick", label: "チャット表示のみ", title: "欄は閉じ、ノートの下に AI に直してもらうチャットの入力欄だけを出す" },
  { value: "hidden", label: "非表示", title: "欄もノートの下の入力欄も出さず、ノートだけを広く見る（吹き出しのボタンでいつでも開ける）" },
];

/** 欄が低くて「チャット表示のみ」を選べないときの説明 */
const CRAMPED_TITLE = "欄が低く、入力欄を出すと本文が見えなくなるので選べません（欄を高くすると選べます）";

/** 吹き出しを押したときの次の見え方（非表示 → チャット表示のみ → 会話を開く → 非表示 … と回る） */
const NEXT_SHOW: Record<NoteChatShow, NoteChatShow> = { hidden: "quick", quick: "open", open: "hidden" };

const labelOf = (value: NoteChatShow) => SHOW_ITEMS.find((item) => item.value === value)?.label ?? "";

/**
 * ノートの見出しの、ノートのチャットの切り替え（吹き出しと ▾ を 1 つのボタンに見せる .panel-split-button）。
 * 吹き出しは押すたびに 3 つの見え方を 非表示 → チャット表示のみ → 会話を開く の順に回し（アイコンでいまの見え方を出す: 会話を開く = アクセントの色の吹き出し /
 * チャット表示のみ = 吹き出し / 非表示 = 斜線の吹き出し）、▾ は 3 つから直に選ぶメニュー。
 * 欄が低くて入力欄を出せない間（quickCramped）は、入力欄を畳んでいるので非表示として見せ、チャット表示のみを飛ばして回す
 */
export function NoteChatToggle({
  open,
  quickHidden,
  quickCramped,
  onOpenChange,
  onQuickHiddenChange,
}: {
  open: boolean;
  /** 閉じている間、ノートの下の入力欄も隠すか */
  quickHidden: boolean;
  /** 欄が低く、ノートの下の入力欄を自動で畳んでいるか（useQuickCramped） */
  quickCramped: boolean;
  onOpenChange: (open: boolean) => void;
  onQuickHiddenChange: (hidden: boolean) => void;
}) {
  const menu = useContextMenu({ align: "end" });
  const current: NoteChatShow = open ? "open" : quickHidden || quickCramped ? "hidden" : "quick";
  const choose = (value: NoteChatShow) => {
    onOpenChange(value === "open");
    // 開くときは閉じ方の選択を変えない（閉じたら、前と同じ閉じ方に戻す）
    if (value !== "open") onQuickHiddenChange(value === "hidden");
  };
  const next = quickCramped && current === "hidden" ? "open" : NEXT_SHOW[current];
  return (
    <span className="panel-split-button note-chat-split">
      <IconButton
        icon={current === "hidden" ? MessageSquareOff : MessageSquare}
        label={`ノートのチャット: ${labelOf(current)}（押すと「${labelOf(next)}」）`}
        aria-pressed={open}
        className={cx("note-chat-toggle", open && "on")}
        onClick={() => choose(next)}
      />
      <IconButton
        icon={ChevronDown}
        label="ノートのチャットの見え方"
        title="会話を開く・チャット表示のみ・非表示から選ぶ"
        iconSize={12}
        className="panel-open-with note-chat-show"
        aria-haspopup="menu"
        aria-expanded={Boolean(menu.menu)}
        onClick={(e) => menu.toggle(e)}
      />
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="ノートのチャットの見え方" ignore=".note-chat-show" onClose={menu.close}>
          {SHOW_ITEMS.map((item) => {
            const blocked = quickCramped && item.value === "quick";
            return (
              <MenuItem key={item.value} role="menuitemradio" checked={current === item.value} disabled={blocked} title={blocked ? CRAMPED_TITLE : item.title} onSelect={() => choose(item.value)}>
                <span className="project-switch-item">{item.label}</span>
                {current === item.value && <Check size={14} aria-hidden />}
              </MenuItem>
            );
          })}
        </PopupMenu>
      )}
    </span>
  );
}
