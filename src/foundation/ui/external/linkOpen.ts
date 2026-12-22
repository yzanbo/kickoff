// リンクを開く関数 openLink（Kickoff の中のリンクはどこにあってもここを通す）。開く所は設定の「リンクを開く場所」と「外部のブラウザ」・⌘・その回の選びで決める（linkDestination.ts）。
// 外から来た文のリンク（出どころ text）は開く前に確認の画面（URL・警告・開く場所）を出し、Kickoff が作った URL（app）は確かめない。
// 「今後確認しない」はドメインごとにアプリ全体で覚える（設定の trusted_link_domains）。警告に当たるリンクは覚えていても毎回確かめる
import { LINK_CONFIRM_TITLE, linkConfirmMessage, linkDomainOf, linkWarnings } from "@shared/foundation/linkWarnings";
import type { AppSettings } from "@shared/foundation/contract/settings";
import { webLinkOf } from "@shared/foundation/linkTarget";
import { applySettings, settingsStore } from "@/foundation/ui/settings/appSettings";
import { confirm, reportFailure } from "@/foundation/ui/kit/ask";
import { open } from "@/foundation/ui/navigation/open";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { browserApps } from "./externalApps";
import { openInBrowserApp } from "./native";
import { destinationChoices, KICKOFF_BROWSER, openButtonLabel, settleDestination, usualDestination, type BrowserEnv, type LinkDestination, type LinkOrigin } from "./linkDestination";

/** リンクを開く頼み */
export interface LinkRequest {
  /** 行き先（http・https のときだけ開く。読み直した形だけを使う） */
  url: string;
  /** リンクの文字（「文字と行き先が違う」の警告に使う。app のリンクは省く） */
  text?: string;
  origin: LinkOrigin;
  /** ⌘（Ctrl）を押しながら押した（Kickoff のブラウザ ⇔ 外部のブラウザを入れ替える） */
  invert?: boolean;
  /** いま見ているプロジェクト（Kickoff のブラウザのタブを開く所。分からない画面では undefined で、外部のブラウザで開く） */
  projectId: number | undefined;
  /** 右クリックのメニューで選んだ開き先（その回だけ。確認の画面の初めの値にもなる） */
  pick?: LinkDestination;
  /** 「Kickoff のブラウザ」の代わりの開き先（開く範囲の中のリンク。省けばプロジェクトのツールパネルのブラウザ） */
  openInKickoff?: (url: string) => void;
}

/** 開く所を決めるのに要る様子（設定・入っているブラウザ・既定のブラウザの名前）を読む */
export async function linkContext(projectId: number | undefined): Promise<{ settings: AppSettings; env: BrowserEnv }> {
  const [settings, apps] = await Promise.all([settingsStore.get().data ?? settingsStore.reload(), browserApps.get().data ?? browserApps.reload().catch(() => ({ installed: [], defaultName: null }))]);
  return { settings, env: { ...apps, kickoffAvailable: projectId !== undefined && inDesktopApp() } };
}

/**
 * 開くかを確かめ、開く所を選んでもらう（確かめずに開いてよければ initial のまま。キャンセルなら null）。
 * 「今後確認しない」を選んだらドメインを覚える。選んだ開き先はこの 1 回だけ（覚えない）
 */
async function confirmOpen(href: string, text: string, initial: LinkDestination, settings: AppSettings, env: BrowserEnv): Promise<LinkDestination | null> {
  const domain = linkDomainOf(href);
  const warnings = linkWarnings(href, text);
  const warned = warnings.length > 0;
  if (!warned && domain !== null && settings.trusted_link_domains.includes(domain)) return initial;
  const select = {
    label: "開く場所",
    options: destinationChoices(env),
    initial,
    confirmLabelOf: (value: string) => openButtonLabel(value as LinkDestination),
  };
  // 警告に当たるリンクとドメインのないリンクは「今後確認しない」を出さない
  const remember = !warned && domain !== null;
  const checks = remember ? [{ label: `${domain} へのリンクは今後確認しない` }] : undefined;
  const answer = await confirm({ title: LINK_CONFIRM_TITLE, message: linkConfirmMessage(href, warnings), confirmLabel: openButtonLabel(initial), checks, select });
  if (!answer) return null;
  if (remember && answer.checked[0]) applySettings({ trusted_link_domains: [...settings.trusted_link_domains, domain] });
  return answer.selected as LinkDestination;
}

/** 決めた所で開く（Kickoff のブラウザは、範囲の開き先があればそこ、なければそのプロジェクトのチャット欄に新しいタブ。AI の browser_open と同じ所） */
function openAt(url: string, dest: LinkDestination, { projectId, openInKickoff }: Pick<LinkRequest, "projectId" | "openInKickoff">): void {
  if (dest === KICKOFF_BROWSER && openInKickoff) openInKickoff(url);
  else if (dest === KICKOFF_BROWSER && projectId !== undefined) open({ kind: "browser", projectId, url });
  else void openInBrowserApp(url, dest === KICKOFF_BROWSER ? "default" : dest).catch(reportFailure("ブラウザを開けませんでした"));
}

/**
 * リンクを開く（どのリンクもここから）。開く所はいつもの開き先（設定と ⌘）か、右クリックで選んだ所。出どころが text なら確認の画面を通す
 * （「今後確認しない」のドメインはそのまま）。http・https でなければ何もしない
 */
export async function openLink(req: LinkRequest): Promise<void> {
  const url = webLinkOf(req.url);
  if (url === null) return;
  const { settings, env } = await linkContext(req.projectId);
  const initial = req.pick !== undefined ? settleDestination(req.pick, settings, env) : usualDestination(settings, req.invert ?? false, env);
  const dest = req.origin === "app" ? initial : await confirmOpen(url, req.text ?? "", initial, settings, env);
  if (dest !== null) openAt(url, settleDestination(dest, settings, env), req);
}

/**
 * HTML の文書（ファイルのプレビュー・HTML のノート）の中のリンク（<base> で解決した URL）が、外のサイト（http・https。この画面の出どころは除く）なら読み直した URL、
 * ほか（この画面の URL・mailto: など。開かない）は null
 */
export function pageWebLink(url: string): string | null {
  const web = webLinkOf(url);
  return web !== null && new URL(web).origin !== location.origin ? web : null;
}
