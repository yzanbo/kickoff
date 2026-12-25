import { useEffect, useState } from "react";
import { CORE_STATE_LABELS, type CoreState } from "@shared/foundation/ipc";
import { errorMessage } from "@shared/foundation/errors";
import { TopNotice } from "@/foundation/ui/kit/TopNotice";
import { coreNative } from "./native";

/**
 * Kickoff のコア（別のプロセス）が落ちた・応答しないときの、画面の上の細い知らせ。
 * 様子はメインプロセスが見張って知らせる（IPC の core.onState）。作り直している間「Kickoff のコアを起動し直しています…」、
 * 作り直すのを止めたら「コアが止まりました［起動し直す］」、応答しなければ「Kickoff のコアが応答しません［起動し直す］［待つ］」。
 * 戻ったら（ready）消える。ブラウザで開いた画面（window.kickoff がない）には出さない
 */
export function CoreStatusNotice() {
  const state = useCoreState();
  const [error, setError] = useState<string | null>(null);
  // 様子が変わったら、前の様子で出した失敗を消す
  const [errorFor, setErrorFor] = useState(state);
  if (errorFor !== state) {
    setErrorFor(state);
    setError(null);
  }
  const label = state ? CORE_STATE_LABELS[state] : null;
  if (!state || !label) return null;
  const core = coreNative();
  const act = (fn: (() => Promise<void>) | undefined) => () => void fn?.().catch((e: unknown) => setError(errorMessage(e)));
  return (
    <TopNotice tone={state === "failed" || state === "unresponsive" ? "ng" : undefined} busy={state === "restarting"} title={label} error={error}>
      {(state === "failed" || state === "unresponsive") && (
        <button type="button" className="btn btn-primary" onClick={act(core?.restart)}>
          起動し直す
        </button>
      )}
      {state === "unresponsive" && (
        <button type="button" className="btn" onClick={act(core?.wait)}>
          待つ
        </button>
      )}
    </TopNotice>
  );
}

/** いまのコアの様子（読み込んだときに聞き、あとは知らせで変える。Mac のアプリでなければ null） */
function useCoreState(): CoreState | null {
  const [state, setState] = useState<CoreState | null>(null);
  useEffect(() => {
    const core = coreNative();
    if (!core) return;
    let live = true;
    const off = core.onState((status) => {
      live = false;
      setState(status.state);
    });
    // 知らせが先に届いていれば、あとから返った答え（古い）で上書きしない
    void core.state().then(
      (status) => live && setState(status.state),
      () => {},
    );
    return off;
  }, []);
  return state;
}
