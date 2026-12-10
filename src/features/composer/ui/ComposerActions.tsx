import "./ComposerActions.css";
import { SendHorizontal, Square, type LucideIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { useCommandKeys, useCommandShortcut, type KeyEntry } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { tipProps } from "@/foundation/ui/kit/HoverTip";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import type { SendWhen } from "./composerKeys";
import { composerKeys } from "./keys";

/** 送信ボタンの右のボタン・右クリックで選べる、ほかの送り先（子チャットに送るなど） */
export interface SendTargetItem {
  label: string;
  /** 名前の下に小さく添える、何が起きるかの一言 */
  hint?: string;
  icon?: LucideIcon;
  /** 組の見出し（同じ見出しの項目を続けて並べ、組の前に区切り線と見出しを置く。「新規の子チャットに送る」など） */
  group?: string;
  title?: string;
  disabled?: boolean;
  onSelect: () => void;
}

/** 送信ボタンの右に置くボタン（名前・アイコン・説明）と、そこで開くメニューの項目 */
export interface SendMenuButton {
  label: string;
  icon: LucideIcon;
  title: string;
  items: SendTargetItem[];
}

/**
 * チャット欄の右下の操作: 送信ボタンの左に置くもの（コンテキストのメーターなど）・送り方の切り替え（作業中・送信待ちがあるとき。
 * 送信ボタンのすぐ左に音声の道具（マイク・▾・音声モードの波形。話して送る流れが手元で済むよう送信の隣に置く）。
 * ⌘ / ⌘⇧ を押している間は、送るキーで使われる方を光らせる）・中断（作業中。中断のキー composer.stop を 1 回押したら「もう一度（そのキー）で中断」、
 * 止めている間は「停止中…」で押せない）・送信（作業中も、書いていれば・録音中なら出す。録音中は文字起こしして送る）。
 * ほかの送り先を選べるとき（sendMenu。子チャットに送るなど）は、丸いボタンの右にそのボタンを置き、押すと送り先を選ぶメニューを開く
 * （作業中で中断のボタンだけのときも出す。ふだんの送り方（「あとで送る」など）は送信ボタンそのものなので、メニューには並べない）。
 * 同じメニューは送信ボタンの右クリックでも開く。
 * plain のとき（会話の圧縮中）は、作業中でもふだんの見た目（送信ボタンの左のもの・送信・右のボタン）にし、中断のボタンを出さない
 * （圧縮の間は返答もツールも動かない。中断のキーを 2 回押す中断は効く）。送り方の切り替え（いま = 圧縮のあとのやり取りが終わってから送る /
 * あとで = 送信待ち）は出す
 */
export function ComposerActions({
  busy,
  stopping,
  stopArmed,
  onStop,
  queueing,
  heldMode,
  busyControls,
  trailing,
  voice,
  canSend,
  recording,
  hasContent,
  sendLabel,
  sendCommand,
  onSubmit,
  sendMenu,
  plain,
}: {
  busy?: boolean;
  stopping?: boolean;
  /** 中断のキーを 1 回押して、もう一度で中断する待ち */
  stopArmed: boolean;
  onStop?: () => void;
  /** 送ると待ちの列に入れる・送り方を選ぶ（作業中・送信待ちがあるとき） */
  queueing: boolean;
  /** ⌘ / ⌘⇧ を押している間の、送るキーで使われる送り方 */
  heldMode?: SendWhen;
  busyControls?: ReactNode;
  trailing?: ReactNode;
  /** 送信ボタンのすぐ左に置く音声の道具（マイク・▾・音声モードの波形） */
  voice?: ReactNode;
  canSend: boolean;
  recording: boolean;
  hasContent: boolean;
  sendLabel?: string;
  /** この欄の送るキー（送信ボタンの説明の見出しと読み上げに、いまのキーを添える。なければ添えない） */
  sendCommand: KeyEntry;
  onSubmit: () => void;
  sendMenu?: SendMenuButton;
  /** 作業中でも、ふだんの見た目にする（会話の圧縮中） */
  plain?: boolean;
}) {
  // 右のボタンで開くときはボタンの上・右端そろえ（右クリックはその位置）
  const menu = useContextMenu({ side: "above", align: "end" });
  const targets = sendMenu?.items ?? [];
  const hasTargets = targets.length > 0;
  const stopKey = useCommandKeys(composerKeys.stop);
  const sendShortcut = useCommandShortcut(sendCommand);
  // 送信ボタンの説明（「名前（説明）」。名前の右に送るキーを添える）
  const sendName = recording ? "録音を止めて、文字起こしした文を入れてそのまま送る" : (sendLabel ?? (queueing ? "待ちの列に入れる" : "送信"));
  const sendNotes = recording ? [] : [!sendLabel && queueing && "いまの作業が終わったら送ります", hasTargets && sendMenu && `右クリック・右のボタンで${sendMenu.label}`].filter(Boolean);
  const sendTip = sendNotes.length > 0 ? `${sendName}（${sendNotes.join("。")}）` : sendName;
  return (
    <div className="composer-actions">
      {trailing}
      {queueing && busyControls && <span className={cx("busy-controls", heldMode && `held-${heldMode}`)}>{busyControls}</span>}
      {/* 作業中は中断。書いていれば（録音中も）、その横に待ちの列に入れるボタン */}
      {busy && onStop && !stopping && stopArmed && <span className="composer-stop-hint">{stopKey ? `もう一度 ${stopKey} で中断` : "もう一度押すと中断"}</span>}
      {busy && onStop && stopping && <span className="composer-stop-hint stopping">停止中…</span>}
      {voice && <span className="composer-voice">{voice}</span>}
      {/* 丸いボタン（中断・送信）と右のボタンは詰めて 1 組に並べる */}
      <span className="send-group">
        {busy && onStop && !plain && (
          <button
            className={cx("send-button stop", stopping && "stopping")}
            title={stopping ? "停止中…（サブエージェント・裏のコマンドが終わるのを待っています）" : stopKey ? `中断（チャット欄で ${stopKey} を 2 回）` : "中断"}
            aria-label={stopping ? "停止中" : "中断"}
            aria-busy={stopping || undefined}
            disabled={stopping}
            onClick={onStop}
          >
            {stopping ? <span className="spinner" aria-hidden /> : <Square size={12} fill="currentColor" />}
          </button>
        )}
        {(plain || !busy || !onStop || (queueing && (hasContent || recording))) && (
          <button
            className="send-button"
            {...tipProps(sendTip, sendShortcut?.label)}
            aria-keyshortcuts={(canSend && sendShortcut?.aria) || undefined}
            aria-label={recording ? "文字起こしして送信" : (sendLabel ?? (queueing ? "待ちの列に入れる" : "送信"))}
            disabled={!canSend}
            onClick={onSubmit}
            onContextMenu={hasTargets ? (e) => menu.open(e) : undefined}
          >
            <SendHorizontal size={17} strokeWidth={2.5} />
          </button>
        )}
        {hasTargets && sendMenu && (
          <IconButton
            icon={sendMenu.icon}
            label={sendMenu.label}
            title={`${sendMenu.title}（送信ボタンの右クリックと同じ）`}
            className="send-more"
            aria-haspopup="menu"
            aria-expanded={menu.isOpen}
            onClick={(e) => menu.toggle(e)}
          />
        )}
      </span>
      {menu.menu && hasTargets && sendMenu && (
        <PopupMenu at={menu.menu.at} label={sendMenu.label} ignore=".send-more" onClose={menu.close}>
          {targets.map((target, i) => {
            const prev = targets[i - 1];
            const startsGroup = target.group !== undefined && target.group !== prev?.group;
            const Icon = target.icon;
            return (
              <Fragment key={`${target.group ?? ""}/${target.label}`}>
                {/* 組の前後に区切り線、組の初めに見出し（同じ言葉を項目ごとにくり返さない） */}
                {i > 0 && (startsGroup || (prev?.group !== undefined && target.group !== prev.group)) && <div className="menu-separator" role="separator" />}
                {startsGroup && <div className="menu-label">{target.group}</div>}
                <MenuItem className="send-target" title={target.title} disabled={target.disabled} onSelect={target.onSelect}>
                  {Icon && <Icon size={15} aria-hidden className="send-target-icon" />}
                  <span className="send-target-text">
                    <span>{target.label}</span>
                    {target.hint && <span className="send-target-hint">{target.hint}</span>}
                  </span>
                </MenuItem>
              </Fragment>
            );
          })}
        </PopupMenu>
      )}
    </div>
  );
}
