// dev-transform-cache.mjs の型（electron.vite.config.ts から読むため）
import type { Plugin } from "vite";

/** P は包む babel のプラグイン（@rolldown/plugin-babel は rolldown の Plugin の型で返すので、Vite の Plugin に寄せない） */
export function devTransformCache<P extends { name: string }>(
  plugin: P | Promise<P>,
  options: { packages: string[]; config: Record<string, unknown>; dir?: string | null },
): Promise<[P, Plugin]>;
