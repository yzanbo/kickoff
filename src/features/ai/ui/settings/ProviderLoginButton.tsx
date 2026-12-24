import { useState } from "react";
import { LogIn } from "lucide-react";
import type { ProviderStatus } from "@shared/ai/types";
import { PROVIDERS, type ProviderInfo } from "@shared/ai/providers";
import type { ProviderId } from "@shared/settings/types";
import { errorMessage } from "@shared/foundation/errors";
import { providersApi } from "@/features/ai/ui/api/providers";
import { useServerEvent } from "@/foundation/ui/api/events";
import { providersStore } from "@/features/ai/ui/stores/providers";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { useExternalBrowser } from "@/foundation/ui/external/externalApps";
import { ExternalAnchor } from "@/foundation/ui/external/ExternalAnchor";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/ai/ui/storage";

/** waiting の opened: Kickoff がログインの URL を開いたか（false なら CLI が自分でブラウザを開いた） */
type LoginState = { kind: "idle" } | { kind: "notice" } | { kind: "starting" } | { kind: "waiting"; opened: boolean } | { kind: "failed"; message: string };

/** 設定の「接続」で、ブラウザでログインできる AI（features の login）がログインしていなければ出すか */
export const canBrowserLogin = (p: ProviderStatus) => p.implemented && p.installed && !p.logged_in && p.capabilities.includes("login");

/** ログインの前に出す注意（AI ごとの表の loginNotice。読んで進んだことがあれば、もう出さない） */
export const loginNoticeOf = (id: ProviderId, seen: boolean): ProviderInfo["loginNotice"] => (seen ? null : PROVIDERS[id].loginNotice);

/**
 * AI のブラウザでのログイン（Codex = ChatGPT でログイン・Gemini = agy 自身の Google のログイン）。押すとコアがログインを始める。
 * URL が返れば外部のブラウザ（設定の「外部のブラウザ」）で開き（「リンクを開く場所」が Kickoff のブラウザでも外。Kickoff のブラウザは切り離したセッションなので、
 * ふだんのブラウザのログインが使えないため）、返らなければ CLI が自分でブラウザを開くので待つだけ。ログインの戻り先は CLI が受け、資格情報も CLI の置き場に書く（Kickoff は持たない）。
 * 初めて押したときに 1 回だけ、その AI の注意（規約で許された形で動かすこと）と規約へのリンクを出す。終わりは SSE の provider_login で受け、AI の状態を読み直す
 */
export function ProviderLoginButton({ provider }: { provider: ProviderStatus }) {
  const [state, setState] = useState<LoginState>({ kind: "idle" });
  const [seen, setSeen] = useSetting(storage.settings.loginNoticeSeen(provider.id));
  const browser = useExternalBrowser();
  const cancel = useAction<"cancel">();
  const notice = loginNoticeOf(provider.id, seen);

  useServerEvent("provider_login", (e) => {
    if (e.provider !== provider.id) return;
    if (e.status === "completed") void providersStore.reload();
    setState(e.status === "failed" ? { kind: "failed", message: e.error ?? "ログインできませんでした" } : { kind: "idle" });
  });

  const start = async () => {
    cancel.reset();
    setState({ kind: "starting" });
    try {
      const { auth_url } = await providersApi.startProviderLogin(provider.id);
      if (auth_url) browser.open(auth_url);
      setState({ kind: "waiting", opened: auth_url !== null });
    } catch (e) {
      setState({ kind: "failed", message: errorMessage(e) });
    }
  };

  // やめたら、知らせ（provider_login）を待たずに戻す（待っている間にコアが起動し直していると、知らせは来ない）
  const stop = async () => {
    if (await cancel.run("cancel", () => providersApi.cancelProviderLogin(provider.id))) setState({ kind: "idle" });
  };

  if (state.kind === "notice" && notice) {
    return (
      <div className="provider-login">
        <p className="small">{notice.text}</p>
        <p className="small">
          <ExternalAnchor href={notice.link.url}>{notice.link.label}</ExternalAnchor>
        </p>
        <div className="input-row">
          <button
            className="btn"
            onClick={() => {
              setSeen(true);
              void start();
            }}
          >
            <LogIn size={14} aria-hidden />
            ログインに進む
          </button>
          <button className="btn" onClick={() => setState({ kind: "idle" })}>
            やめる
          </button>
        </div>
      </div>
    );
  }
  if (state.kind === "waiting") {
    return (
      <div className="provider-login">
        <p className="muted small">{state.opened ? "ブラウザでログインしてください。" : `${provider.label} が開くブラウザでログインしてください。`}終わると、ここに反映されます。</p>
        <button className="btn" disabled={cancel.busy !== null} onClick={() => void stop()}>
          やめる
        </button>
        <ErrorText message={cancel.error} />
      </div>
    );
  }
  return (
    <div className="provider-login">
      <button className="btn" disabled={state.kind === "starting"} onClick={() => (notice ? setState({ kind: "notice" }) : void start())}>
        <LogIn size={14} aria-hidden />
        {state.kind === "starting" ? "開いています…" : "ブラウザでログイン"}
      </button>
      {state.kind === "failed" && <ErrorText message={state.message} />}
    </div>
  );
}
