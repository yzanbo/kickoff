import "./QueuedHeadActions.css";
import { OctagonPause, Pause, Play, Plus, Trash2 } from "lucide-react";
import { QUEUE_ACTIONS, type QueueAction } from "@shared/chat/types";
import { isGatedMessage } from "@shared/chat/queueActions";
import { cx } from "@/foundation/ui/lib/cx";
import { confirm } from "@/foundation/ui/kit/ask";
import { QUEUE_ACTION_LOOKS } from "@/features/compact/ui";
import { useQueueActions } from "./queueContext";
import { QueueHeadButton } from "./QueueHeadButton";
import { SendAllMenu } from "./SendAllMenu";

/**
 * 送信待ちの見出しの右の操作（選んでいないとき。選んでいるときは QueuedSelectionActions と入れ替える）。
 * 何に効くかで 3 つのまとまりに分ける（まとまりの中は折り返さず、狭ければまとまりごと次の行へ回る）:
 * - 追加: 列に行（線）を 1 つ足す物（一時停止・会話の圧縮・コンテキストの消去）。足したあとはドラッグ・↑↓ で位置を決める。
 *   見出しは「＋追加」
 * - 送り方: 終わったら自動で送るか（列全体の設定）と、いますべて送る
 * - すべて消す（取り消せないので、ほかと離していちばん右に）
 * すべて送る・すべて消すは 2 件以上のときだけ（1 件なら行のボタンと同じになるため）。挟んだあとは一覧を開いて見せる
 */
export function QueuedHeadTools({ busy }: { busy: boolean }) {
  const { view } = useQueueActions();
  const count = view.messages.length;
  return (
    <div className="queued-head-tools">
      <span className="queued-head-group" role="group" aria-label="送信待ちに追加">
        <span className="queued-head-group-label" aria-hidden title="右のボタンで、送信待ちに一時停止・圧縮・コンテキスト消去の行を追加します。追加した行はドラッグ・↑↓ で位置を決めます">
          <Plus size={11} />
          追加
        </span>
        <QueuedStopButton />
        {QUEUE_ACTIONS.map((a) => (
          <QueuedActionButton key={a} action={a} />
        ))}
      </span>
      <span className="queued-head-group queued-head-send" role="group" aria-label="送り方">
        <QueuedModeButton busy={busy} />
        {/* 押すと、まとめて 1 件で送るか・1 件ずつ順に送るかを選ぶ */}
        {count > 1 && <SendAllMenu count={count} busy={busy} holds={view.paused || view.stops.length > 0} hasGated={view.messages.some(isGatedMessage)} />}
      </span>
      {count > 1 && <QueuedRemoveAllButton count={count} />}
    </div>
  );
}

/** 終わったら自動で送るか、送らずに止めておくか（いまの状態を出し、押すと切り替える。チャットごと） */
function QueuedModeButton({ busy }: { busy: boolean }) {
  const { c, view } = useQueueActions();
  const { paused } = view;
  return (
    <QueueHeadButton
      icon={paused ? Pause : Play}
      label={paused ? "止めています" : "自動で送る"}
      className={cx("queued-mode", paused && "paused")}
      aria-pressed={paused}
      aria-label={paused ? "止めています（押すと、自動で送るに戻す）" : "自動で送ります（押すと、送らずに止めておく）"}
      title={
        paused
          ? `いまの作業が終わっても送らずに止めておきます。行の「すぐ送る」で 1 件ずつ送れます。押すと、自動で送るに戻します${busy ? "" : "（先頭をすぐ送ります）"}`
          : "いまの作業が終わったら、先頭から順に自動で送ります。押すと、送らずに止めておきます（移動の前などに）"
      }
      onClick={() => void c.run({ op: "set_paused", paused: !paused })}
    />
  );
}

/**
 * 「一時停止」（自動で送るのを一度止める位置）を、いちばん上（1 件目の上 = 位置 0）に挟む。
 * 名前は、押した結果（「今の分で止める」など）ではなく、列に挟む物の名前で呼ぶ。置いたあとは、線のつまみのドラッグ・↑↓ で止める位置へ動かす。
 * 1 件目の上にもう印があっても押せ、押すたびにいちばん上に 1 本ずつ重なる（何本か足してから、1 本ずつ止めたい位置へ動かせるように。続けて押しても先回りした線から足す）
 */
function QueuedStopButton() {
  const { c, view, open } = useQueueActions();
  return (
    <QueueHeadButton
      icon={OctagonPause}
      label="一時停止"
      look="outline"
      className="queued-add-stop"
      aria-label="一時停止をいちばん上に挟む"
      title="自動で送るのを一度止める位置（一時停止）を、列のいちばん上に挟みます（押すたびに 1 本ずつ重なります）。線をドラッグ・↑↓ で、止めたい位置へ動かせます"
      onClick={() => void c.run({ op: "set_stops", stops: [0, ...view.stops] }).then((ok) => ok && open())}
    />
  );
}

/**
 * 「圧縮」「コンテキスト消去」: その行を列のいちばん下に足す（そこまで送ったら、会話を要約する・新しい会話で始める）。
 * 置いたあとは、行のつまみのドラッグ・↑↓ で位置を決める。色は行と同じ（queueActionLooks の tone）
 */
function QueuedActionButton({ action }: { action: QueueAction }) {
  const { c, open } = useQueueActions();
  const look = QUEUE_ACTION_LOOKS[action];
  return (
    <QueueHeadButton
      icon={look.icon}
      label={look.button}
      look="outline"
      className={cx("queued-add-action", look.tone)}
      aria-label={`${look.button}の行をいちばん下に足す`}
      title={look.addTitle}
      onClick={() => void c.run({ op: "add_action", action, after: null }).then((ok) => ok && open())}
    />
  );
}

/** 送信待ちをすべて消す（確かめてから） */
function QueuedRemoveAllButton({ count }: { count: number }) {
  const { c } = useQueueActions();
  return (
    <QueueHeadButton
      icon={Trash2}
      label="すべて消す"
      look="outline"
      className="queued-remove"
      aria-label="すべて消す"
      title={`送信待ちの ${count} 件をすべて消す（確かめてから）`}
      onClick={() =>
        void confirm({
          title: `送信待ちの ${count} 件をすべて消しますか？`,
          message: "消した指示は送られません。元に戻せません。",
          confirmLabel: "すべて消す",
          danger: true,
        }).then(async (ok) => {
          if (ok) await c.run({ op: "clear" });
        })
      }
    />
  );
}
