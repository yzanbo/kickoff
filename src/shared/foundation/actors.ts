// 操作したのが人か AI か（記録と、操作の知らせに添える。上の層も下の層も同じ値で読むよう、機能の取り決めでなく土台に置く）
export const ACTORS = ["user", "ai"] as const;
export type Actor = (typeof ACTORS)[number];
export const ACTOR_LABELS: Record<Actor, string> = { user: "人", ai: "AI" };
