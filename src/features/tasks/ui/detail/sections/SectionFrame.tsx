import "./SectionFrame.css";
import type { ReactNode } from "react";

/** 1 件の画面の欄をひとまとまりにする枠（見出しと、右の短い文。畳めない） */
export function SectionFrame({ title, note, children }: { title: string; note?: string | null; children: ReactNode }) {
  return (
    <section className="task-frame" aria-label={title}>
      <div className="task-frame-head">
        <span className="task-frame-title">{title}</span>
        {note && <span className="task-frame-note">{note}</span>}
      </div>
      {children}
    </section>
  );
}
