import { formatDuration } from '../../domain/terminal/shell-integration.js';
import { arrangeSubagents, type SubagentRow } from '../../domain/terminal/subagents.js';
import type { PaneColor } from '../../domain/workspace/colors.js';
import type { TerminalSnapshot } from '../../domain/terminal/types.js';
import { paneColorVar } from './color-menu.js';
import { openContextMenu, type MenuEntry } from './context-menu.js';
import { button, el } from './panel.js';
import { reconcile } from './reconcile.js';
import { formatTokens } from './usage-view.js';

/** Um terminal na barra lateral; o App monta a partir dos paineis. */
export interface SidebarTerminal {
  readonly info: TerminalSnapshot;
  readonly focused: boolean;
  /** Ponto de estado e descricao, como no cabecalho do terminal. */
  readonly dotStatus: string;
  readonly stateLabel: string;
  /** Diretorio, branch do worktree e comando. */
  readonly place: string;
}

export interface SidebarWorkspace {
  readonly id: string;
  readonly name: string;
  readonly color: PaneColor;
  readonly active: boolean;
  readonly collapsed: boolean;
  readonly terminals: readonly SidebarTerminal[];
}

export interface WorkspaceSidebarCallbacks {
  onSwitch(workspaceId: string): void;
  onCollapse(workspaceId: string, collapsed: boolean): void;
  onNewTerminal(workspaceId: string): void;
  onColor(workspaceId: string, anchor: HTMLElement): void;
  /** Dialogo de workspaces: criar, renomear, apagar. */
  onManage(): void;
  onGo(terminalId: string): void;
  /** Levar para outro workspace (pergunta qual). */
  onMove(terminalId: string): void;
  onCloseTerminal(terminalId: string): void;
  onClose(): void;
}

interface TerminalNode {
  readonly element: HTMLLIElement;
  update(terminal: SidebarTerminal): void;
}

interface WorkspaceNode {
  readonly element: HTMLLIElement;
  update(workspace: SidebarWorkspace, canMove: boolean): void;
}

/**
 * Barra lateral esquerda: todos os workspaces, cada um expansivel com os seus
 * terminais, na ordem de criacao, e cada terminal com os subagentes do Claude.
 *
 * As linhas sao reaproveitadas pelo id em vez de recriadas: os terminais mudam
 * de estado o tempo todo, e trocar o elemento entre o mousedown e o mouseup
 * engoliria o clique (e o foco do teclado).
 */
export class WorkspaceSidebar {
  readonly element = el('aside', 'sidebar');
  private readonly list = el('ul', 'sidebar-list');
  private readonly nodes = new Map<string, WorkspaceNode>();

  constructor(private readonly callbacks: WorkspaceSidebarCallbacks) {
    const head = el('div', 'sidebar-head');
    const title = el('span', 'sidebar-title');
    title.textContent = 'Workspaces';
    head.append(
      title,
      button('+', 'Criar, renomear ou apagar workspaces (Ctrl+Shift+O)', () => this.callbacks.onManage()),
      button('✕', 'Fechar a barra lateral (Ctrl+Shift+B)', () => this.callbacks.onClose()),
    );
    this.element.setAttribute('aria-label', 'Workspaces e terminais');
    this.element.append(head, this.list);
    this.element.hidden = true;
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  setOpen(open: boolean): void {
    this.element.hidden = !open;
  }

  render(workspaces: readonly SidebarWorkspace[]): void {
    reconcile(this.list, this.nodes, workspaces, (item) => item.id, (item) => workspaceNode(item.id, this.callbacks),
      (node, item) => node.update(item, workspaces.length > 1));
  }
}

function workspaceNode(id: string, callbacks: WorkspaceSidebarCallbacks): WorkspaceNode {
  const element = el('li', 'sidebar-workspace');
  const row = el('div', 'sidebar-workspace-row');
  const list = el('ul', 'sidebar-terminals');
  const empty = el('div', 'sidebar-empty');
  empty.textContent = 'Nenhum terminal aberto';
  const nodes = new Map<string, TerminalNode>();
  let current: SidebarWorkspace | null = null;
  let movable = false;

  const chevron = button('▸', '', () => callbacks.onCollapse(id, !current?.collapsed));
  chevron.classList.add('sidebar-chevron');
  const name = button('', '', () => {
    // No workspace em uso nao ha para onde trocar: o nome abre e fecha a lista.
    if (current?.active) callbacks.onCollapse(id, !current.collapsed);
    else {
      if (current?.collapsed) callbacks.onCollapse(id, false);
      callbacks.onSwitch(id);
    }
  });
  name.classList.add('sidebar-workspace-name');
  const waiting = el('span', 'sidebar-waiting');
  const count = el('span', 'sidebar-count');
  const add = button('+', 'Novo terminal neste workspace', () => callbacks.onNewTerminal(id));
  add.classList.add('sidebar-add');
  row.append(chevron, name, waiting, count, add);
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    openContextMenu(event.clientX, event.clientY, [
      { label: 'Trocar para este workspace', disabled: current?.active ?? false, run: () => callbacks.onSwitch(id) },
      { label: 'Novo terminal aqui', run: () => callbacks.onNewTerminal(id) },
      { label: 'Cor…', run: () => callbacks.onColor(id, count) },
      null,
      { label: 'Gerenciar workspaces…', hint: 'Ctrl+Shift+O', run: () => callbacks.onManage() },
    ]);
  });
  element.append(row, list, empty);

  return {
    element,
    update(workspace, canMove) {
      current = workspace;
      movable = canMove;
      const { active, collapsed, terminals } = workspace;
      element.classList.toggle('active', active);
      element.style.setProperty('--ws-color', paneColorVar(workspace.color));
      element.classList.toggle('collapsed', collapsed);
      chevron.title = collapsed ? 'Expandir' : 'Recolher';
      chevron.setAttribute('aria-expanded', String(!collapsed));
      chevron.setAttribute('aria-label', `${chevron.title} ${workspace.name}`);
      name.textContent = workspace.name;
      name.title = active ? `${workspace.name} (em uso)` : `Trocar para "${workspace.name}"`;
      if (active) name.setAttribute('aria-current', 'true');
      else name.removeAttribute('aria-current');
      const asking = terminals.filter((terminal) => terminal.info.needsAttention).length;
      waiting.hidden = asking === 0;
      waiting.textContent = `● ${asking}`;
      waiting.title = `${asking} aguardando voce`;
      count.textContent = String(terminals.length);
      count.title = `${terminals.length} ${terminals.length === 1 ? 'terminal' : 'terminais'}`;
      list.hidden = collapsed || terminals.length === 0;
      empty.hidden = collapsed || terminals.length > 0;
      reconcile(list, nodes, terminals, (item) => item.info.id,
        (item) => terminalNode(item.info.id, callbacks, () => movable), (node, item) => node.update(item));
    },
  };
}

function terminalNode(id: string, callbacks: WorkspaceSidebarCallbacks, canMove: () => boolean): TerminalNode {
  const element = el('li', '');
  const row = el('button', 'sidebar-terminal');
  row.type = 'button';
  const dot = el('span', 'status-dot');
  const text = el('span', 'sidebar-terminal-text');
  const name = el('span', 'sidebar-terminal-name');
  const detail = el('span', 'sidebar-terminal-detail');
  text.append(name, detail);
  row.append(dot, text);
  const subagents = subagentTree(() => callbacks.onGo(id));
  element.append(row, subagents.element);
  row.addEventListener('click', () => callbacks.onGo(id));
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    const entries: MenuEntry[] = [
      { label: 'Ir para o terminal', run: () => callbacks.onGo(id) },
      { label: 'Mover para outro workspace…', disabled: !canMove(), run: () => callbacks.onMove(id) },
      null,
      { label: 'Fechar', danger: true, run: () => callbacks.onCloseTerminal(id) },
    ];
    openContextMenu(event.clientX, event.clientY, entries);
  });

  return {
    element,
    update({ info, focused, dotStatus, stateLabel, place }) {
      row.classList.toggle('focused', focused);
      row.classList.toggle('attention', info.needsAttention);
      row.classList.toggle('notice', info.notice !== null);
      row.style.setProperty('--row-color', info.color ? paneColorVar(info.color) : 'transparent');
      row.title = [info.name, stateLabel, place, info.notice ? `🔔 ${info.notice}` : ''].filter(Boolean).join('\n');
      dot.dataset.status = dotStatus;
      name.textContent = info.name;
      detail.textContent = place;
      subagents.update(info);
    },
  };
}

/** Subagentes de um terminal: os que rodam, em arvore, e os terminados atras de um botao. */
function subagentTree(onGo: () => void): { readonly element: HTMLElement; update(info: TerminalSnapshot): void } {
  const element = el('div', 'sidebar-subagents');
  const activeList = el('ul', '');
  const finishedList = el('ul', '');
  const activeNodes = new Map<string, SubagentNode>();
  const finishedNodes = new Map<string, SubagentNode>();
  let expanded = false;
  const toggle = el('button', 'sidebar-subagents-done');
  toggle.type = 'button';
  const showExpanded = () => {
    toggle.setAttribute('aria-expanded', String(expanded));
    finishedList.hidden = !expanded;
  };
  toggle.addEventListener('click', () => {
    expanded = !expanded;
    showExpanded();
  });
  showExpanded();
  element.append(activeList, toggle, finishedList);

  return {
    element,
    update(info) {
      const now = Date.now();
      const { active, finished } = arrangeSubagents(info.subagents);
      element.hidden = info.subagents.length === 0;
      activeList.hidden = active.length === 0;
      toggle.hidden = finished.length === 0;
      toggle.textContent = `✓ ${finished.length} ${finished.length === 1 ? 'concluido' : 'concluidos'}`;
      const create = () => subagentNode(onGo);
      const update = (node: SubagentNode, row: SubagentRow) => node.update(row, now);
      reconcile(activeList, activeNodes, active, (row) => row.agent.id, create, update);
      reconcile(finishedList, finishedNodes, finished, (row) => row.agent.id, create, update);
    },
  };
}

interface SubagentNode {
  readonly element: HTMLLIElement;
  update(row: SubagentRow, now: number): void;
}

function subagentNode(onGo: () => void): SubagentNode {
  const element = el('li', '');
  const row = el('button', 'sidebar-subagent');
  row.type = 'button';
  const dot = el('span', 'status-dot');
  const text = el('span', 'sidebar-subagent-text');
  const meta = el('span', 'sidebar-subagent-meta');
  row.append(dot, text, meta);
  element.append(row);
  row.addEventListener('click', onGo);
  return {
    element,
    update({ agent, depth }, now) {
      const running = agent.endedAt === null;
      const elapsed = formatDuration((agent.endedAt ?? now) - agent.startedAt);
      const tokens = agent.tokens === null ? null : formatTokens(agent.tokens);
      dot.dataset.status = running ? 'running' : 'exited';
      // A tarefa diz mais que o tipo; o tipo completo fica no tooltip.
      text.textContent = agent.description ?? agent.type;
      meta.textContent = [elapsed, tokens].filter(Boolean).join(' · ');
      row.style.setProperty('--depth', String(Math.min(depth, 4)));
      row.title = [
        `Subagente ${agent.type} · ${running ? 'rodando' : 'concluido'}`,
        agent.description ?? '',
        `${elapsed}${tokens ? ` · ${tokens} tokens` : ''}`,
      ].filter(Boolean).join('\n');
    },
  };
}
