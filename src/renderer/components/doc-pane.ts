import type { Doc } from '../../domain/docs/doc.js';
import { isMarkdownPath } from '../../domain/docs/doc.js';
import type { CanvasRect } from '../../domain/workspace/layout.js';
import type { MultiTermApi } from '../../shared/contract.js';
import { renderMarkdown } from '../markdown.js';
import { shortenPath } from '../paths.js';
import type { Appearance } from '../theme.js';
import { button, el, type Panel } from './panel.js';

export interface DocCallbacks {
  onFocus(id: string): void;
  onMaximize(id: string): void;
  onClose(id: string): void;
  onOpenEditor(id: string): void;
  /** Link para outro `.md`, relativo a este. */
  onOpenDoc(fromId: string, path: string): void;
}

/** Documento Markdown formatado, so leitura. Acompanha o arquivo: mudou no disco, redesenha no mesmo ponto. */
export class DocPane implements Panel {
  readonly element: HTMLElement;
  readonly header: HTMLElement;
  private readonly article: HTMLElement;
  private readonly body: HTMLElement;
  private readonly maximizeBtn: HTMLButtonElement;
  private doc: Doc;
  private fontSize: number;
  private scale = 1;
  /** Cada leitura tem um numero: uma lenta nao desenha por cima da seguinte. */
  private reading = 0;

  constructor(
    doc: Doc,
    private readonly api: MultiTermApi,
    private readonly callbacks: DocCallbacks,
    appearance: Appearance,
  ) {
    this.doc = doc;
    this.fontSize = appearance.fontSize;
    this.element = el('div', 'pane doc');
    this.element.dataset.id = doc.id;

    this.header = el('div', 'pane-header');
    const icon = el('span', 'note-icon');
    icon.textContent = '¶';
    const name = el('div', 'pane-name');
    name.textContent = this.name;
    const place = el('div', 'pane-cwd');
    place.textContent = shortenPath(doc.path.slice(0, -this.name.length - 1) || '/');
    const title = el('div', 'pane-title');
    title.title = doc.path;
    title.append(name, place);
    const actions = el('div', 'pane-actions');
    this.maximizeBtn = button('⤢', 'Maximizar / restaurar', () => this.callbacks.onMaximize(this.id));
    this.maximizeBtn.classList.add('maximize-btn');
    actions.append(
      button('✎', 'Abrir no editor', () => this.callbacks.onOpenEditor(this.id)),
      button('⧉', 'Copiar o caminho', () => void navigator.clipboard.writeText(this.doc.path)),
      this.maximizeBtn,
      button('✕', 'Fechar (o arquivo fica)', () => this.callbacks.onClose(this.id)),
    );
    this.header.append(icon, title, actions);

    this.article = el('article', 'doc-content');
    this.body = el('div', 'pane-body doc-body');
    // Recebe o foco para rolar com as setas, PgUp/PgDn e espaco.
    this.body.tabIndex = 0;
    this.body.append(this.article);
    this.element.append(this.header, this.body);
    this.element.addEventListener('mousedown', () => this.callbacks.onFocus(this.id));

    this.applyFontSize();
    void this.reload();
  }

  get id(): string {
    return this.doc.id;
  }

  get path(): string {
    return this.doc.path;
  }

  get name(): string {
    return this.doc.path.split('/').pop()!;
  }

  get workspaceId(): string {
    return this.doc.workspaceId;
  }

  moveToWorkspace(workspaceId: string): void {
    this.doc = { ...this.doc, workspaceId };
    this.api.updateDoc(this.id, { workspaceId });
  }

  get canvasRect(): CanvasRect | null {
    return this.doc.rect;
  }

  set canvasRect(rect: CanvasRect | null) {
    this.doc = { ...this.doc, rect };
    this.api.updateDoc(this.id, { rect });
  }

  /** Le o arquivo de novo, mantendo a rolagem. */
  async reload(): Promise<void> {
    const reading = ++this.reading;
    const content = await this.api.readDoc(this.id);
    if (reading !== this.reading) return;
    const top = this.body.scrollTop;
    if ('error' in content) {
      const message = el('p', 'doc-error');
      message.textContent = content.error;
      this.article.replaceChildren(message);
      return;
    }
    this.article.replaceChildren(renderMarkdown(content.text, {
      onLink: (href) => this.follow(href),
      loadImage: (src) => this.api.readDocImage(this.id, src),
    }));
    this.body.scrollTop = top;
  }

  private follow(href: string): void {
    const [path = '', anchor = ''] = href.split('#') as [string, string?];
    if (!path) {
      const target = safeDecode(anchor).toLowerCase();
      [...this.article.querySelectorAll<HTMLElement>('[data-anchor]')]
        .find((heading) => heading.dataset.anchor === target)?.scrollIntoView({ block: 'start' });
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
      this.api.openExternal(href);
    } else if (isMarkdownPath(path)) {
      this.callbacks.onOpenDoc(this.id, safeDecode(path));
    }
  }

  refit(): void {
    // O texto se ajusta sozinho ao painel.
  }

  /** O nome e o do arquivo: nao se renomeia por aqui. */
  rename(): void {}

  focus(): void {
    if (!this.element.contains(document.activeElement)) this.body.focus({ preventScroll: true });
  }

  setFocused(focused: boolean): void {
    this.element.classList.toggle('focused', focused);
  }

  setMaximized(maximized: boolean): void {
    this.maximizeBtn.textContent = maximized ? '⤡' : '⤢';
  }

  setScale(scale: number): void {
    this.scale = scale;
    this.applyFontSize();
  }

  setAppearance(appearance: Appearance): void {
    this.fontSize = appearance.fontSize;
    this.applyFontSize();
  }

  /** Os tamanhos do documento sao em `em`: seguem este. */
  private applyFontSize(): void {
    this.article.style.fontSize = `${(this.fontSize + 2) * this.scale}px`;
  }

  dispose(): void {
    this.reading += 1;
    this.element.remove();
  }
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
