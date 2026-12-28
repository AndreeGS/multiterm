import { paneColorVar } from './color-menu.js';
import type { PaneColor } from '../../domain/workspace/colors.js';
import { button, DRAG_END_EVENT, el } from './panel.js';
import { reconcile } from './reconcile.js';

/** Um painel (terminal, nota ou lista) do workspace em uso. */
export interface Tab {
  readonly id: string;
  readonly label: string;
  /** Linhas do tooltip: estado, diretorio... */
  readonly detail: string;
  /** Ponto de estado do terminal, ou o simbolo de nota/lista. */
  readonly mark: { readonly status: string } | { readonly glyph: string };
  readonly color: PaneColor | null;
  /** Na tela agora (numa aba dividida, os dois paineis estao). */
  readonly active: boolean;
  readonly focused: boolean;
  /** Lado desta aba numa divisao. */
  readonly split: 'left' | 'right' | null;
  readonly attention: boolean;
  /** Documento que o agente abriu e voce ainda nao viu. */
  readonly fresh: boolean;
}

export interface TabBarCallbacks {
  onGo(id: string): void;
  onClose(id: string): void;
  onRename(id: string): void;
  /** Arrastou a aba para antes de `beforeId` (`null` = fim). */
  onMove(id: string, beforeId: string | null): void;
  onMenu(id: string, x: number, y: number): void;
}

/** Quanto o mouse anda antes de um clique virar arrasto. */
const DRAG_THRESHOLD = 5;

interface TabNode {
  readonly element: HTMLElement;
  update(tab: Tab, index: number): void;
}

/**
 * Abas do workspace em uso, no layout de um painel por vez. As linhas sao
 * reaproveitadas pelo id (ver `reconcile`): o estado dos terminais muda o
 * tempo todo, e recriar a aba engoliria o clique.
 */
export class TabBar {
  readonly element = el('div', 'tabs');
  private readonly nodes = new Map<string, TabNode>();
  private activeId: string | null = null;
  /** Um arrasto acabou de terminar: o clique que o navegador manda em seguida nao conta. */
  private justDragged = false;

  constructor(private readonly callbacks: TabBarCallbacks) {
    this.element.setAttribute('role', 'tablist');
    this.element.setAttribute('aria-label', 'Paineis do workspace');
    // Roda do mouse percorre as abas quando nao cabem todas.
    this.element.addEventListener('wheel', (event) => {
      if (event.deltaY === 0 || event.ctrlKey) return;
      this.element.scrollLeft += event.deltaY;
      event.preventDefault();
    }, { passive: false });
  }

  /** Arrasta a aba pela barra; um risco mostra onde ela vai cair. */
  private startDrag(id: string, start: MouseEvent): void {
    let dragging = false;
    let before: string | null = null;
    const mark = () => {
      for (const [other, node] of this.nodes) node.element.classList.toggle('drop-before', dragging && other === before);
      this.element.classList.toggle('drop-end', dragging && before === null);
    };
    const move = (event: MouseEvent) => {
      if (!dragging && Math.abs(event.clientX - start.clientX) < DRAG_THRESHOLD) return;
      if (!dragging) {
        dragging = true;
        this.nodes.get(id)?.element.classList.add('dragging-tab');
        document.body.classList.add('dragging');
      }
      const next = [...this.element.children].find((child) => {
        const box = child.getBoundingClientRect();
        return event.clientX < box.left + box.width / 2;
      });
      before = [...this.nodes].find(([, node]) => node.element === next)?.[0] ?? null;
      mark();
    };
    const finish = (commit: boolean) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', onKey, true);
      if (!dragging) return;
      dragging = false;
      mark();
      this.nodes.get(id)?.element.classList.remove('dragging-tab');
      document.body.classList.remove('dragging');
      window.dispatchEvent(new Event(DRAG_END_EVENT));
      this.justDragged = true;
      setTimeout(() => { this.justDragged = false; }, 0);
      if (commit) this.callbacks.onMove(id, before);
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !dragging) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', onKey, true);
  }

  render(tabs: readonly Tab[]): void {
    const indexes = new Map(tabs.map((tab, index) => [tab.id, index]));
    reconcile(this.element, this.nodes, tabs, (tab) => tab.id, (tab) => tabNode(tab.id, {
        ...this.callbacks,
        onGo: (id) => { if (!this.justDragged) this.callbacks.onGo(id); },
      }, (event) => this.startDrag(tab.id, event)),
      (node, tab) => node.update(tab, indexes.get(tab.id)!));
    const active = (tabs.find((tab) => tab.active && tab.focused) ?? tabs.find((tab) => tab.active))?.id ?? null;
    // So ao trocar: senao cada mudanca de estado desfaria a rolagem de quem procura uma aba.
    if (active && active !== this.activeId) this.nodes.get(active)?.element.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    this.activeId = active;
  }
}

function tabNode(id: string, callbacks: TabBarCallbacks, onGrab: (event: MouseEvent) => void): TabNode {
  const element = el('div', 'tab');
  const main = el('button', 'tab-main');
  main.type = 'button';
  main.setAttribute('role', 'tab');
  const mark = el('span', '');
  const label = el('span', 'tab-label');
  const number = el('span', 'tab-number');
  main.append(mark, label, number);
  const close = button('✕', 'Fechar (Ctrl+Shift+W)', () => callbacks.onClose(id));
  close.classList.add('tab-close');
  element.append(main, close);
  main.addEventListener('click', () => callbacks.onGo(id));
  main.addEventListener('dblclick', () => callbacks.onRename(id));
  main.addEventListener('mousedown', (event) => {
    if (event.button === 0) onGrab(event);
  });
  element.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    callbacks.onMenu(id, event.clientX, event.clientY);
  });
  // Botao do meio fecha, como no navegador; sem o mousedown ele colaria ou rolaria a pagina.
  element.addEventListener('mousedown', (event) => {
    if (event.button === 1) event.preventDefault();
  });
  element.addEventListener('auxclick', (event) => {
    if (event.button === 1) callbacks.onClose(id);
  });

  return {
    element,
    update(tab, index) {
      element.classList.toggle('active', tab.active);
      element.classList.toggle('focused', tab.focused);
      element.classList.toggle('attention', tab.attention);
      element.classList.toggle('fresh', tab.fresh);
      element.classList.toggle('split-left', tab.split === 'left');
      element.classList.toggle('split-right', tab.split === 'right');
      element.classList.toggle('colored', tab.color !== null);
      if (tab.color) element.style.setProperty('--tab-color', paneColorVar(tab.color));
      main.setAttribute('aria-selected', String(tab.active));
      const shortcut = index < 9 ? `Alt+${index + 1}` : '';
      main.title = [tab.label, tab.detail, shortcut].filter(Boolean).join('\n');
      if ('status' in tab.mark) {
        mark.className = 'status-dot';
        mark.dataset.status = tab.mark.status;
        mark.textContent = '';
      } else {
        mark.className = 'tab-glyph';
        mark.textContent = tab.mark.glyph;
      }
      label.textContent = tab.label;
      number.textContent = index < 9 ? String(index + 1) : '';
    },
  };
}
