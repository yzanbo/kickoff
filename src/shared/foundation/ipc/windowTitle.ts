/** ウィンドウの名前の長さの上限（メインは、これより長い名前の頼みを断る） */
export const WINDOW_TITLE_MAX = 300;

/** 上限に収めた名前（ブラウザのページの題名は、いくらでも長くなる） */
export const fitWindowTitle = (title: string): string => (title.length > WINDOW_TITLE_MAX ? `${title.slice(0, WINDOW_TITLE_MAX - 1)}…` : title);
