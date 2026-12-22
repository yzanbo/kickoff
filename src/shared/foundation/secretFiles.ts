// 秘密の値が入っていそうなファイルの見分け（名前だけで見る。純粋）。画面の保存に書きかけを残さない・見本の .env を読まない・写さないのに使う

/** 見本の .env の終わり（値は仮のもの） */
const SAMPLE = /\.(example|sample|template|dist|defaults?)$/i;
/** .env・.env.local など（見本も含む） */
const ENV = /^\.env(\..+)?$/;
const SECRET = [/\.pem$/i, /\.key$/i, /^id_(rsa|ed25519)$/, /^\.npmrc$/, /^\.netrc$/];

/** 値の入った .env か（見本は除く）。name はファイル名 */
export const isEnvFile = (name: string): boolean => ENV.test(name) && !SAMPLE.test(name);

/** 秘密の値が入っていそうなファイルか。path はファイル名でも、フォルダの付いたパスでもよい */
export function isSecretFile(path: string): boolean {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return isEnvFile(name) || SECRET.some((re) => re.test(name));
}
