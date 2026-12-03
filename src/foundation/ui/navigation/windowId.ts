// 窓の ID（画面が頼みに付けてコアに渡し、コアが知らせにそのまま載せる。知らせを出す窓を、頼んだ窓に絞るため）
import { POPOUT_PREFIX } from "./popout";

/** 読み込んだときの URL のハッシュ（中で URL を書き換える別ウィンドウ（ノート）もあるので、窓の ID は開いたときのものから作る） */
const loadedPath = globalThis.location?.hash.replace(/^#/, "") ?? "";

/** メインのウィンドウの ID */
export const MAIN_WINDOW_ID = "main";

/** 窓の ID（別ウィンドウは開いたときの URL のハッシュ = メインプロセスの別ウィンドウの一覧のキー、ほかはメインのウィンドウ） */
export const windowIdOf = (path: string): string => (path.startsWith(POPOUT_PREFIX) ? path : MAIN_WINDOW_ID);

/** この窓の ID（読み込み直しても同じ） */
export const thisWindowId = (): string => windowIdOf(loadedPath);
