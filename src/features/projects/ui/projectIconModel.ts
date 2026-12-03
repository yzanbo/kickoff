import type { Project } from "@shared/projects/types";
import { initialOf } from "./projectColor";

/** 印に出すもの（頭文字・自分で決めた文字・画像。画像の URL は読めるまで null で、その間は頭文字を出す） */
export type ProjectIconFace = { kind: "letters"; text: string } | { kind: "image"; url: string };

/** 印の中身を決める（純粋。画像の URL がまだなければ頭文字） */
export function iconFaceOf(project: Pick<Project, "name" | "icon_kind" | "icon_text">, imageUrl: string | null): ProjectIconFace {
  if (project.icon_kind === "image" && imageUrl !== null) return { kind: "image", url: imageUrl };
  if (project.icon_kind === "text" && project.icon_text !== null) return { kind: "letters", text: project.icon_text };
  return { kind: "letters", text: initialOf(project.name) };
}

