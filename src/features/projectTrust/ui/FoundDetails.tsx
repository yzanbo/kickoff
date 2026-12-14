import "./FoundDetails.css";
import { foundSections } from "@shared/projectTrust/found";
import type { FoundConfig } from "@shared/projectTrust/types";
import { LazyDetails } from "@/foundation/ui/kit/LazyDetails";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { hasTrustFileOpener, openTrustFile } from "./trustFileOpener";

interface Props {
  found: FoundConfig;
  projectId?: number;
  worktree?: string | null;
  fromDialog?: boolean;
}

/** 作業場所で見つけた AI の設定の一覧（信頼の確かめと設定の「見つけたものを見る」を開いたとき。信頼する前に、動くコマンドを全文で確かめられるように） */
export function FoundDetails({ found, projectId, worktree = null, fromDialog = false }: Props) {
  const sections = foundSections(found);
  if (sections.length === 0) return null;
  const canOpen = projectId !== undefined && inDesktopApp() && hasTrustFileOpener();
  return (
    <LazyDetails className="trust-found" summary={<summary className="trust-found-summary">見つけたものを見る</summary>}>
      {() => (
        <dl className="trust-found-list">
          {sections.map((section) => (
            <div key={section.title} className="trust-found-section">
              <dt>{section.title}</dt>
              {section.rows.map((row, i) => (
                <dd key={i}>
                  <span className="trust-found-head">{row.head}</span>
                  {row.file &&
                    (canOpen ? (
                      <button
                        type="button"
                        className="trust-found-file-btn"
                        onClick={() => openTrustFile({ projectId, worktree, file: row.file!, fromDialog })}
                      >
                        {row.file}
                      </button>
                    ) : (
                      <span className="trust-found-file">{row.file}</span>
                    ))}
                  {row.code && <code className="trust-found-code">{row.code}</code>}
                </dd>
              ))}
            </div>
          ))}
        </dl>
      )}
    </LazyDetails>
  );
}
