// 送る前の添付の並び（残す先ごとに 1 つ。アップロードの途中・失敗したものも含む）。入力欄の部品でなくここが持つので、欄が外れても・書きかけを別の残す先へ移しても、
// チップとアップロードが付いていく。アップロードできた分だけを下書きの店（ComposerDraft）に残し、ほかのウィンドウ・外から足した分は読むたびに合わせる
import type { Attachment } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import { createSignal } from "@/foundation/ui/store";
import { subscribeDraftEvents, type ComposerDraft } from "./composerDraft";

export interface PendingFile {
  key: string;
  file: File;
  /** 選んだ画像（プレビューを選んだファイルから出す。残していた添付は保存先のサムネイル） */
  preview?: true;
  attachment?: Attachment;
  error?: string;
}

const newKey = () => `${Date.now()}-${Math.random()}`;

/** 残していた添付をチップにする（いま出しているものと同じ添付は、そのチップのまま。画像のサムネイルは保存先から出す） */
function restore(list: readonly Attachment[], current: readonly PendingFile[]): PendingFile[] {
  return list.map(
    (attachment) =>
      current.find((f) => f.attachment?.id === attachment.id) ?? { key: newKey(), file: new File([], attachment.name, { type: attachment.mime }), attachment },
  );
}

export const uploadedOf = (files: readonly PendingFile[]): Attachment[] => files.flatMap((f) => (f.attachment ? [f.attachment] : []));
/** アップロードの途中のものがあるか */
export const hasUploading = (files: readonly PendingFile[]): boolean => files.some((f) => !f.attachment && f.error === undefined);

/** アップロードの途中・失敗した添付を、いま持っている並び（書きかけを移すと替わる。外したら消える） */
const holders = new Map<string, DraftFiles>();

class DraftFiles {
  private files: readonly PendingFile[] = [];
  /** 最後に残した（読んだ）添付（自分の書き換えを読み直さない・残せなかったときにチップを消さない） */
  private seen: readonly Attachment[] = [];
  private readonly changed = createSignal<void>();
  /** 書きかけの知らせの見張り（店に残っていないものがある間だけ） */
  private unfollow: (() => void) | null = null;

  constructor(private readonly draft: ComposerDraft) {}

  /** いまの並び（変わるまで同じ配列）。残す先がほかで書き換わっていたら、途中のものは残したまま合わせる */
  list = (): readonly PendingFile[] => {
    const now = this.draft.read().attachments;
    if (now !== this.seen && JSON.stringify(now) !== JSON.stringify(this.seen)) this.files = [...restore(now, this.files), ...this.files.filter((f) => !f.attachment)];
    this.seen = now;
    return this.files;
  };

  subscribe = (listener: () => void): (() => void) => {
    const offs = [this.changed.subscribe(listener), this.draft.subscribe(listener)];
    return () => offs.forEach((off) => off());
  };

  /** 選んだファイルを足し、アップロードを始める（終わったら、そのとき持っている並びに入れる。外したものは捨てる） */
  add(file: File, upload: () => Promise<Attachment>): void {
    const key = newKey();
    this.set([...this.list(), { key, file, ...(file.type.startsWith("image/") ? { preview: true as const } : {}) }]);
    const finish = (result: Pick<PendingFile, "attachment" | "error">) => {
      const holder = holders.get(key);
      holder?.set(holder.list().map((f) => (f.key === key ? { ...f, ...result } : f)));
    };
    void upload().then(
      (attachment) => finish({ attachment }),
      (e: unknown) => finish({ error: errorMessage(e) }),
    );
  }

  remove(key: string): void {
    this.set(this.list().filter((f) => f.key !== key));
  }

  /** すべて外す（送ったあと） */
  clear(): void {
    this.set([]);
  }

  /** アップロードの途中のものがなくなるまで待つ（失敗も、終わったうちに数える） */
  uploaded(): Promise<void> {
    if (!hasUploading(this.list())) return Promise.resolve();
    return new Promise((resolve) => {
      const off = this.changed.subscribe(() => {
        if (hasUploading(this.list())) return;
        off();
        resolve();
      });
    });
  }

  private set(next: readonly PendingFile[]): void {
    for (const f of this.files) if (holders.get(f.key) === this) holders.delete(f.key);
    for (const f of next) if (!f.attachment) holders.set(f.key, this);
    this.files = next;
    const uploaded = uploadedOf(next);
    if (JSON.stringify(uploaded) !== JSON.stringify(this.seen)) {
      // 書いたことの知らせの中で読み直されても、並べ替えない
      this.seen = uploaded;
      this.draft.write({ attachments: uploaded });
      this.seen = this.draft.read().attachments;
    }
    this.follow(next.some((f) => !f.attachment));
    this.changed.emit();
  }

  /** 書きかけを別の残す先へ移したら、店に残っていないものを連れていく。書きかけごと要らなくなったら捨てる */
  private follow(on: boolean): void {
    if (!on) {
      this.unfollow?.();
      this.unfollow = null;
      return;
    }
    this.unfollow ??= subscribeDraftEvents((e) => {
      if ("gone" in e) {
        if (e.gone === this.draft.id) this.clear();
        return;
      }
      if (e.moved[0] !== this.draft.id) return;
      const left = this.list().filter((f) => !f.attachment);
      this.set(this.list().filter((f) => f.attachment));
      const into = draftFiles(e.into);
      into.set([...into.list(), ...left]);
    });
  }
}

const byDraft = new WeakMap<ComposerDraft, DraftFiles>();

/** その下書きの添付の並び（下書きの店は、残す先ごとに同じものが返る） */
export function draftFiles(draft: ComposerDraft): DraftFiles {
  let files = byDraft.get(draft);
  if (!files) byDraft.set(draft, (files = new DraftFiles(draft)));
  return files;
}
