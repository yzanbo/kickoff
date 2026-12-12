// GitHub の画面の本文の画像のうち、連携先のリポジトリの中のファイルを指すものを読む（GitHubService.repoImage がプロジェクトのアカウントの中で呼ぶ）
import { isFileOfRepo, repoFileOfUrl } from "@shared/github/repoImage";
import { imageFileType, isIcnsFile } from "@shared/files/imageFiles";
import { Invalid, NotFound } from "@/foundation/core/errors";
import type { GitHubContext } from "./ghApi";

/** 本文の画像（リポジトリの中のファイル）の大きさの上限 */
const GITHUB_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

/**
 * 非公開のリポジトリは鍵がないと読めないので、プロジェクトのアカウントの gh api で取る（鍵は画面に渡さない）。1MB までは contents の答えの base64、
 * それより大きければ blob で読む。ほかのリポジトリ・画像でない・大きすぎるものは 400
 */
export async function readRepoImage({ api, host, repo }: GitHubContext, url: string): Promise<{ bytes: Buffer; type: string }> {
  const file = repoFileOfUrl(url, host);
  if (!file || !isFileOfRepo(file, repo)) throw new Invalid(`連携先のリポジトリ（${repo}）のファイルの画像だけを読めます`);
  const type = isIcnsFile(file.path) ? null : imageFileType(file.path);
  if (!type) throw new Invalid("画像のファイルではありません");
  const encodedPath = file.path.split("/").map(encodeURIComponent).join("/");
  const meta = (await api.rest(`repos/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(file.ref)}`)).body as {
    type?: unknown;
    size?: unknown;
    sha?: unknown;
    content?: unknown;
    encoding?: unknown;
  } | null;
  if (meta?.type !== "file" || typeof meta.sha !== "string") throw new NotFound("画像のファイルが見つかりません");
  if (Number(meta.size ?? 0) > GITHUB_IMAGE_MAX_BYTES) throw new Invalid("画像が大きすぎます（10MB まで）");
  let content = meta.encoding === "base64" && typeof meta.content === "string" ? meta.content : "";
  if (!content) {
    const blob = (await api.rest(`repos/${repo}/git/blobs/${meta.sha}`)).body as { content?: unknown } | null;
    content = typeof blob?.content === "string" ? blob.content : "";
  }
  return { bytes: Buffer.from(content, "base64"), type };
}
