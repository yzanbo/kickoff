// テーマごとの地の色（面の 4 段）と、重ね（文字の色を半透明で重ねる地）の割合。
// 画面の CSS（foundation/ui/styles/tokens.css の --bg-sunken・--bg・--bg-elev・--bg-strong・--fill-*）と同じ値で、
// CSS を使えないところ（Mermaid・図の画像・スマホ）がここから読む（tokens.css と同じかは app/renderer/bootScript.test.ts で確かめる）
import { blendRgb, parseColor } from "./color";

/** 面の 4 段と、重ねに使う文字の色 */
export type ThemeSurfaces = {
  /** 沈んだ地: サイドバーの囲い・タブの列・下の帯・コードのかたまり */
  sunken: string;
  /** 地: ウィンドウ・囲いの中身・入力欄 */
  bg: string;
  /** 浮いた地: カード・チャット欄・浮く物・ボタン */
  elev: string;
  /** 強い塗り: 自分の吹き出し・スイッチの溝 */
  strong: string;
  /** 文字の色（重ねの色のもと） */
  text: string;
};

export const THEME_SURFACES = {
  dark: { sunken: "#0f1313", bg: "#141818", elev: "#191f1f", strong: "#3b4343", text: "#f5f7f7" },
  light: { sunken: "#f2f4f6", bg: "#ffffff", elev: "#f8f9fa", strong: "#e1e4e7", text: "#171a1d" },
} as const satisfies Record<"dark" | "light", ThemeSurfaces>;

export const FILL_LEVELS = ["subtle", "hover", "selected"] as const;
export type FillLevel = (typeof FILL_LEVELS)[number];

/**
 * 重ねの文字の色の割合（0〜1）。地の上での OKLCH の明るさの差が、うっすら 0.03・乗せ 0.055・選択 0.10 になる値。
 * ライトは同じ差に多めの割合が要る
 */
export const THEME_FILLS = {
  dark: { subtle: 0.035, hover: 0.06, selected: 0.11 },
  light: { subtle: 0.045, hover: 0.085, selected: 0.145 },
} as const satisfies Record<"dark" | "light", Record<FillLevel, number>>;

/** 面 base の上に重ねを重ねた、不透明な色（#rrggbb。読めない色なら base のまま） */
export function fillOver(theme: "dark" | "light", level: FillLevel, base: string): string {
  const top = parseColor(THEME_SURFACES[theme].text)?.rgb;
  const bottom = parseColor(base)?.rgb;
  if (!top || !bottom) return base;
  return `#${blendRgb(top, THEME_FILLS[theme][level], bottom)
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;
}
