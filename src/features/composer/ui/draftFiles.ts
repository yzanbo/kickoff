// 送る前の添付の並び（残す先ごとに 1 つ。アップロードの途中・失敗したものも含む）。入力欄の部品でなくここが持つので、欄が外れても・書きかけを別の残す先へ移しても、
// チップとアップロードが付いていく。アップロードできた分だけを下書きの店（ComposerDraft）の添付に残し、ほかのウィンドウ・外から足した分は読むたびに合わせる。
// 新しいチャットの下書きは、途中・失敗したものも名前だけ（WaitingFile）を店に残す。ファイルを持たないほかのウィンドウも、待つ・失敗を見る・外すができるように
import type { Attachment } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import { thisWindowId } from "@/foundation/ui/navigation/windowId";
import { createSignal } from "@/foundation/ui/store";
import { subscribeDraftEvents, type ComposerDraft } from "./composerDraft";
import { NO_WAITING, type WaitingFile } from "./storedDrafts";

export interface PendingFile {
  key: string;
  file: File;
  /** 選んだ画像（プレビューを選んだファイルから出す。残していた添付は保存先のサムネイル） */
  preview?: true;
  attachment?: Attachment;
  error?: string;
  /** ほかのウィンドウがアップロードしている（file は名前だけの空のファイル） */
  elsewhere?: WaitingFile;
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

/**
 * チップに出すもの: 保存できたら保存した添付（大きさは保存したもの。チャットの記録は中身をあとから作るので、選んだ時点では 0。画像のサムネイルを保存先から出せる）。
 * まだなら選んだファイルの名前と大きさ（ほかのウィンドウのものは、店に残した大きさ。ここにあるファイルは空）
 */
export const chipOf = ({ attachment, elsewhere, file }: PendingFile): Attachment | Pick<Attachment, "name" | "mime" | "size"> =>
  attachment ?? { name: file.name, mime: file.type, size: elsewhere?.size ?? file.size };

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** 店に残す、まだ入っていない添付（ほかのウィンドウのものは、書いてあったまま） */
const waitingOf = (files: readonly PendingFile[]): WaitingFile[] =>
  files.flatMap((f) => (f.attachment ? [] : [f.elsewhere ?? { key: f.key, name: f.file.name, mime: f.file.type, size: f.file.size, window: thisWindowId(), ...(f.error === undefined ? {} : { error: f.error }) }]));

/** アップロードの途中・失敗した添付を、いま持っている並び（書きかけを移すと替わる。外したら消える） */
const holders = new Map<string, DraftFiles>();

/** このウィンドウが、その添付（チップのキー）のファイルを持っているか（持っていなければ、待っても入らない） */
export const holdsFile = (key: string): boolean => holders.has(key);

class DraftFiles {
  private files: readonly PendingFile[] = [];
  /** 最後に残した（読んだ）添付（自分の書き換えを読み直さない・残せなかったときにチップを消さない） */
  private seen: readonly Attachment[] = [];
  /** 最後に残した（読んだ）、まだ入っていない添付 */
  private waiting: readonly WaitingFile[] = NO_WAITING;
  private readonly changed = createSignal<void>();
  /** 書きかけの知らせの見張り（店に残っていないものがある間だけ） */
  private unfollow: (() => void) | null = null;

  constructor(private readonly draft: ComposerDraft) {}

  /** いまの並び（変わるまで同じ配列）。残す先がほかで書き換わっていたら、途中のものは残したまま合わせる */
  list = (): readonly PendingFile[] => {
    const { attachments, waiting = NO_WAITING } = this.draft.read();
    if (!same(attachments, this.seen)) this.files = [...restore(attachments, this.files), ...this.files.filter((f) => !f.attachment)];
    if (!same(waiting, this.waiting)) this.files = [...this.files.filter((f) => f.attachment), ...this.withWaiting(waiting)];
    this.seen = attachments;
    this.waiting = waiting;
    return this.files;
  };

  /** 途中・失敗したものを、店に合わせる: ほかのウィンドウが足した・終えた・失敗したものは出し直し、このウィンドウのものは、ほかで外されていたら（残してあったのに消えていたら）捨てる */
  private withWaiting(waiting: readonly WaitingFile[]): PendingFile[] {
    const has = (list: readonly WaitingFile[], key: string) => list.some((w) => w.key === key);
    const own = this.files.filter((f) => !f.attachment && !f.elsewhere);
    const kept = own.filter((f) => has(waiting, f.key) || !has(this.waiting, f.key));
    for (const f of own) if (!kept.includes(f)) this.release(f.key);
    const done = this.files.filter((f) => f.attachment);
    const others = waiting.filter((w) => ![...kept, ...done].some((f) => f.key === w.key));
    return [...kept, ...others.map((w) => ({ key: w.key, file: new File([], w.name, { type: w.mime }), elsewhere: w, ...(w.error === undefined ? {} : { error: w.error }) }))];
  }

  private release(key: string): void {
    if (holders.get(key) === this) holders.delete(key);
  }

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

  /** このウィンドウでアップロードの途中のものがなくなるまで待つ（失敗したもの・ほかのウィンドウで外したものも、終わったうちに数える） */
  uploaded(): Promise<void> {
    const uploading = () => hasUploading(this.list().filter((f) => !f.elsewhere));
    if (!uploading()) return Promise.resolve();
    return new Promise((resolve) => {
      const off = this.subscribe(() => {
        if (uploading()) return;
        off();
        resolve();
      });
    });
  }

  private set(next: readonly PendingFile[]): void {
    for (const f of this.files) this.release(f.key);
    for (const f of next) if (!f.attachment) holders.set(f.key, this);
    this.files = next;
    const uploaded = uploadedOf(next);
    const waiting = this.draft.read().waiting === undefined ? NO_WAITING : waitingOf(next);
    const patch = { ...(same(uploaded, this.seen) ? {} : { attachments: uploaded }), ...(same(waiting, this.waiting) ? {} : { waiting }) };
    if (Object.keys(patch).length > 0) {
      // 書いたことの知らせの中で読み直されても、並べ替えない
      this.seen = uploaded;
      this.waiting = waiting;
      // 終わった添付と、待っている添付から外すのは 1 回で書く（間に読んだほかのウィンドウが、添付なしで送れてしまわないように）
      this.draft.write(patch);
      const now = this.draft.read();
      this.seen = now.attachments;
      this.waiting = now.waiting ?? NO_WAITING;
      // 保存がいっぱいで、終わった添付の印が店に残ったら、まだ持っていることにする（手放すと、続いていない印として失敗にされる。次に書けたときに印ごと消える）
      for (const f of next) if (this.waiting.some((w) => w.key === f.key)) holders.set(f.key, this);
    }
    this.follow(next.some((f) => !f.attachment));
    this.changed.emit();
  }

  /** 書きかけを別の残す先へ移したら、このウィンドウが持つ途中・失敗したものを連れていく（ほかのウィンドウのものは、移した側が cutWaiting で失敗にして写す）。書きかけごと要らなくなったら捨てる */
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
      const left = this.list().filter((f) => !f.attachment && !f.elsewhere);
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
