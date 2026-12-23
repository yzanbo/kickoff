// GitHub のホスト（github.com。GitHub Enterprise ならそのホスト）。連携先・アカウント・gh・画面の URL は、すべてホストを受け取って組み立てる。
// いま Kickoff が GitHub として扱うのは github.com だけ（GITHUB_HOSTS）。Enterprise を足すときの手順はその JSDoc
/** github.com（ホストを決めていないときの既定） */
export const GITHUB_DEFAULT_HOST = "github.com";

/**
 * Kickoff が GitHub として扱うホスト（いまは github.com だけ）。GitHub Enterprise を足すときは、ここに足す（ほかの所はホストを受け取って動く）。
 * 残りの手順: ① この一覧を gh にログインしているホスト（gh auth status --json hosts のキー）から作る ② アカウントの一覧（listGitHubAccounts）を連携先のホストで出す
 * ③ git と AI のチャットに渡すトークン（k.workplace.git・turn.ts の githubEnvForGit()）に連携先のホストを渡す ④ githubStatus のホスト
 * ⑤ 画面の CSP（src/app/renderer/index.html の img-src）に本文の画像のホストを足す
 */
export const GITHUB_HOSTS: readonly string[] = [GITHUB_DEFAULT_HOST];

/** ホストを比べる形（小文字。純粋な関数） */
export const normalizeGitHubHost = (host: string) => host.trim().toLowerCase();

/** GitHub として扱うホストか（hosts の既定は GITHUB_HOSTS。純粋な関数） */
export const isGitHubHost = (host: string, hosts: readonly string[] = GITHUB_HOSTS) => hosts.some((h) => normalizeGitHubHost(h) === normalizeGitHubHost(host));

/** SSH を 443 番で受けるホスト（ssh://git@ssh.github.com:443/…）は、github.com そのもの */
const SSH_OVER_HTTPS_HOST = "ssh.github.com";

/** ~/.ssh/config で付けた別名と見てよいホストか（「.」のない名前か「github.com-…」「….github.com」。どこへつながるかは分からない。純粋な関数） */
export const isSshAliasHost = (host: string) => !host.includes(".") || host.startsWith(`${GITHUB_DEFAULT_HOST}-`) || host.endsWith(`.${GITHUB_DEFAULT_HOST}`);

/** 名前に「github」の区切りがあるホストか（「github.work」のような別名か、GitHub Enterprise。どこへつながるかは分からない。純粋な関数） */
export const looksLikeGitHubHost = (host: string) => normalizeGitHubHost(host).split(/[.-]/).includes("github");

/**
 * git の remote の URL を、ホストと「持ち主」「名前」に分ける（https・ssh://・git@ の形。git@ は、ユーザー名を省いたものと、コロンのあとに「/」があるものも。読めなければ null。純粋な関数）。
 * ホストは小文字にそろえ、ssh.github.com は github.com にする
 */
export function parseRemoteUrl(url: string): { host: string; owner: string; name: string } | null {
  const m =
    /^https?:\/\/(?:[^@/]+@)?([^/:@\s]+)(?::\d+)?\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(url.trim()) ??
    /^ssh:\/\/(?:[^@/]+@)?([^/:@\s]+)(?::\d+)?\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(url.trim()) ??
    /^(?:[^@/:\s]+@)?([^/:@\s]+):(?!\/\/)\/?([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(url.trim());
  if (!m) return null;
  const host = normalizeGitHubHost(m[1]);
  return { host: host === SSH_OVER_HTTPS_HOST ? GITHUB_DEFAULT_HOST : host, owner: m[2], name: m[3] };
}

/** github.com か（Enterprise でない。純粋な関数） */
export const isDefaultGitHubHost = (host: string) => normalizeGitHubHost(host) === GITHUB_DEFAULT_HOST;

/** ホストの Web のページの頭（https://ホスト。純粋な関数） */
export const githubWebOrigin = (host: string) => `https://${normalizeGitHubHost(host)}`;

/** URL のホスト（読めなければ null。純粋な関数） */
export function githubHostOfUrl(url: string): string | null {
  try {
    return normalizeGitHubHost(new URL(url).host) || null;
  } catch {
    return null;
  }
}
