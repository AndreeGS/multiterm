import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { applyDocPatch, type Doc, type DocPatch } from '../../domain/docs/doc.js';
import { orphanIds } from '../../domain/workspace/workspace.js';
import type { JsonDocsStore } from '../../infrastructure/persistence/json-docs-store.js';
import { DebouncedSave } from '../debounced-save.js';

const SAVE_DEBOUNCE_MS = 600;
/** Um `stat` por documento aberto: barato, e nao se perde quando o editor troca o arquivo por outro ao salvar. */
const WATCH_MS = 1000;

/** Caso de uso: documentos Markdown abertos em paineis, e o aviso de que um deles mudou no disco. */
export class DocsService {
  private readonly docs = new Map<string, Doc>();
  /** Data e tamanho vistos por ultimo, por id (`''` = nao existe). */
  private readonly versions = new Map<string, string>();
  private readonly saver = new DebouncedSave(SAVE_DEBOUNCE_MS, () => this.store.save(this.list()));
  private timer: NodeJS.Timeout | null = null;
  private checking = false;

  constructor(
    private readonly store: JsonDocsStore,
    private readonly onChanged: (id: string) => void,
  ) {
    for (const doc of store.load()) this.docs.set(doc.id, doc);
  }

  start(): void {
    this.timer = setInterval(() => void this.check(), WATCH_MS);
    this.timer.unref();
  }

  list(): Doc[] {
    return [...this.docs.values()];
  }

  get(id: string): Doc | null {
    return this.docs.get(id) ?? null;
  }

  /** O mesmo arquivo no mesmo workspace e um painel so. */
  open(path: string, workspaceId: string): Doc {
    const open = this.list().find((doc) => doc.path === path && doc.workspaceId === workspaceId);
    if (open) return open;
    const doc: Doc = { id: randomUUID(), path, rect: null, workspaceId };
    this.docs.set(doc.id, doc);
    this.saver.schedule();
    return doc;
  }

  update(id: string, patch: DocPatch): void {
    const doc = this.docs.get(id);
    if (!doc) return;
    this.docs.set(id, applyDocPatch(doc, patch));
    this.saver.schedule();
  }

  /** Fecha o painel; o arquivo nao e tocado. */
  remove(id: string): void {
    this.versions.delete(id);
    if (this.docs.delete(id)) this.saver.schedule();
  }

  adoptOrphans(validIds: ReadonlySet<string>, target: string): void {
    for (const id of orphanIds(this.docs.values(), validIds)) this.update(id, { workspaceId: target });
  }

  removeWorkspace(workspaceId: string): void {
    for (const doc of this.list()) if (doc.workspaceId === workspaceId) this.remove(doc.id);
  }

  flush(): void {
    this.saver.flush();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async check(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      for (const { id, path } of this.list()) {
        const version = await stat(path).then((info) => `${info.mtimeMs}:${info.size}`, () => '');
        if (!this.docs.has(id)) continue;
        const before = this.versions.get(id);
        this.versions.set(id, version);
        if (before !== undefined && before !== version) this.onChanged(id);
      }
    } finally {
      this.checking = false;
    }
  }
}
