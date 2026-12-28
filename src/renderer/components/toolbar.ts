import { gridTemplate, LAYOUTS, TABS_LAYOUT, type LayoutId } from '../../domain/workspace/layout.js';
import type { PaneColor } from '../../domain/workspace/colors.js';
import { paneColorVar } from './color-menu.js';
import { openContextMenu } from './context-menu.js';
import type { TabBar } from './tab-bar.js';

export interface ToolbarCallbacks {
  onNewTerminal(): void;
  /** Trocar de workspace (ou criar/renomear/apagar). */
  onWorkspaces(): void;
  /** Botao direito no nome do workspace: escolher a cor dele. */
  onWorkspaceColor(anchor: HTMLElement): void;
  /** Abrir um terminal a partir de um template. */
  onTemplates(): void;
  onNewNote(): void;
  onNewTaskList(): void;
  onOpenDoc(): void;
  onLayout(layout: LayoutId): void;
  onPage(delta: number): void;
  /** Pular para o proximo terminal que pediu atencao. */
  onNextAttention(): void;
  onRestoreSession(): void;
  onDiscardSession(): void;
  onSettings(): void;
  /** Abre/fecha o painel de agentes. */
  onToggleAgents(): void;
  /** Abre/fecha a barra lateral de workspaces. */
  onToggleSidebar(): void;
  /** Reiniciar instalando a versao nova ja baixada. */
  onInstallUpdate(): void;
}

export class Toolbar {
  readonly element = document.createElement('div');
  private readonly layoutBtn = document.createElement('button');
  private layout: LayoutId = 'free';
  private readonly pageGroup = document.createElement('div');
  private readonly pageLabel = document.createElement('span');
  private readonly prevBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly attentionBtn = document.createElement('button');
  private readonly sessionGroup = document.createElement('div');
  private readonly restoreBtn = document.createElement('button');
  private readonly workspaceBtn = document.createElement('button');
  /** Nome do workspace e as abas dele, numa moldura com a cor dele. */
  private readonly workspaceGroup = document.createElement('div');
  private readonly agentsBtn = document.createElement('button');
  private readonly sidebarBtn = document.createElement('button');
  private readonly updateBtn = document.createElement('button');

  constructor(private readonly callbacks: ToolbarCallbacks, private readonly tabs: TabBar) {
    this.element.className = 'toolbar';

    this.sidebarBtn.className = 'sidebar-btn';
    this.sidebarBtn.textContent = '☰';
    this.sidebarBtn.title = 'Barra lateral com os workspaces e seus terminais (Ctrl+Shift+B)';
    this.sidebarBtn.setAttribute('aria-label', 'Barra lateral');
    this.sidebarBtn.addEventListener('click', () => this.callbacks.onToggleSidebar());

    this.workspaceBtn.className = 'workspace-btn';
    this.workspaceBtn.addEventListener('click', () => this.callbacks.onWorkspaces());
    this.workspaceBtn.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      this.callbacks.onWorkspaceColor(this.workspaceBtn);
    });

    const newBtn = document.createElement('button');
    newBtn.className = 'new-btn';
    newBtn.textContent = '+';
    newBtn.title = 'Novo terminal (Ctrl+Shift+T)';
    newBtn.setAttribute('aria-label', 'Novo terminal');
    newBtn.addEventListener('click', () => this.callbacks.onNewTerminal());

    const moreBtn = document.createElement('button');
    moreBtn.className = 'more-btn';
    moreBtn.textContent = '▾';
    moreBtn.title = 'Abrir template, nota ou lista de tarefas';
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.addEventListener('click', () => {
      const box = moreBtn.getBoundingClientRect();
      openContextMenu(box.left, box.bottom + 4, [
        { label: 'Novo terminal', hint: 'Ctrl+Shift+T', run: () => this.callbacks.onNewTerminal() },
        { label: 'Terminal de um template…', run: () => this.callbacks.onTemplates() },
        null,
        { label: 'Nova nota', hint: 'Ctrl+Shift+N', run: () => this.callbacks.onNewNote() },
        { label: 'Nova lista de tarefas', hint: 'Ctrl+Shift+L', run: () => this.callbacks.onNewTaskList() },
        { label: 'Abrir documento (.md)…', hint: 'Ctrl+Shift+E', run: () => this.callbacks.onOpenDoc() },
      ]);
    });

    const newGroup = document.createElement('div');
    newGroup.className = 'split-btn';
    newGroup.append(newBtn, moreBtn);

    // Um botao so com o layout atual; as opcoes abrem num menu.
    this.layoutBtn.className = 'layout-btn layout-picker';
    this.layoutBtn.setAttribute('aria-haspopup', 'menu');
    this.layoutBtn.addEventListener('click', () => {
      const box = this.layoutBtn.getBoundingClientRect();
      openContextMenu(box.left, box.bottom + 4, LAYOUTS.map((layout) => ({
        label: LAYOUT_NAMES[layout],
        hint: LAYOUT_HINTS[layout],
        icon: layoutIcon(layout),
        checked: layout === this.layout,
        run: () => this.callbacks.onLayout(layout),
      })));
    });

    this.pageGroup.className = 'group';
    this.prevBtn = pagerButton('‹', () => this.callbacks.onPage(-1));
    this.nextBtn = pagerButton('›', () => this.callbacks.onPage(1));
    this.pageLabel.className = 'label';
    this.pageGroup.append(this.prevBtn, this.pageLabel, this.nextBtn);

    this.attentionBtn.className = 'attention-btn';
    this.attentionBtn.hidden = true;
    this.attentionBtn.addEventListener('click', () => this.callbacks.onNextAttention());

    this.sessionGroup.className = 'group session-group';
    this.sessionGroup.hidden = true;
    this.restoreBtn.className = 'restore-btn';
    this.restoreBtn.addEventListener('click', () => this.callbacks.onRestoreSession());
    const discardBtn = document.createElement('button');
    discardBtn.textContent = '✕';
    discardBtn.title = 'Descartar a sessao anterior';
    discardBtn.addEventListener('click', () => this.callbacks.onDiscardSession());
    this.sessionGroup.append(this.restoreBtn, discardBtn);

    this.workspaceGroup.className = 'workspace-group';
    this.workspaceGroup.append(this.workspaceBtn, this.tabs.element);

    const spacer = document.createElement('div');
    spacer.className = 'spacer';

    this.agentsBtn.className = 'agents-btn';
    this.agentsBtn.textContent = '◨';
    this.agentsBtn.title = 'Painel com todos os agentes e o que cada um espera de voce (Ctrl+Shift+G)';
    this.agentsBtn.setAttribute('aria-label', 'Painel de agentes');
    this.agentsBtn.addEventListener('click', () => this.callbacks.onToggleAgents());

    this.updateBtn.className = 'update-btn';
    this.updateBtn.hidden = true;
    this.updateBtn.addEventListener('click', () => this.callbacks.onInstallUpdate());

    const settingsBtn = document.createElement('button');
    settingsBtn.className = 'settings-btn';
    settingsBtn.textContent = '⚙';
    settingsBtn.title = 'Configuracoes e consumo do Claude (Ctrl+,)';
    settingsBtn.addEventListener('click', () => this.callbacks.onSettings());

    this.element.append(
      this.sidebarBtn,
      this.workspaceGroup,
      newGroup,
      spacer,
      this.attentionBtn,
      this.sessionGroup,
      this.updateBtn,
      this.pageGroup,
      this.layoutBtn,
      this.agentsBtn,
      settingsBtn,
    );
  }

  /** Versao nova baixada: o botao para reiniciar e atualizar aparece. */
  setUpdate(version: string | null): void {
    this.updateBtn.hidden = version === null;
    if (!version) return;
    this.updateBtn.textContent = `⬆ v${version}`;
    this.updateBtn.title = `MultiTerm ${version} baixado. Clique para reiniciar e atualizar ` +
      '(os terminais fecham; restaure a sessao depois).';
  }

  setAgentsPanel(open: boolean): void {
    this.agentsBtn.classList.toggle('active', open);
    this.agentsBtn.setAttribute('aria-pressed', String(open));
  }

  setSidebar(open: boolean): void {
    this.sidebarBtn.classList.toggle('active', open);
    this.sidebarBtn.setAttribute('aria-pressed', String(open));
  }

  setLayout(layout: LayoutId): void {
    this.layout = layout;
    this.tabs.element.hidden = layout !== TABS_LAYOUT;
    this.layoutBtn.replaceChildren(layoutIcon(layout));
    this.layoutBtn.setAttribute('aria-label', `Layout: ${LAYOUT_NAMES[layout]}`);
    this.layoutBtn.title = `Layout: ${LAYOUT_TITLES[layout]}`;
  }

  /** Workspace em uso; `elsewhere` = algum terminal de outro workspace aguarda voce. */
  setWorkspace(name: string, color: PaneColor, elsewhere: boolean): void {
    this.workspaceGroup.style.setProperty('--ws-color', paneColorVar(color));
    this.workspaceBtn.textContent = `▤ ${name}`;
    this.workspaceBtn.classList.toggle('attention', elsewhere);
    this.workspaceBtn.title = 'Workspace em uso: clique para trocar, criar, renomear ou apagar (Ctrl+Shift+O); botao direito para a cor' +
      (elsewhere ? '\n● Ha terminal aguardando voce em outro workspace.' : '');
  }

  setAttention(count: number): void {
    this.attentionBtn.hidden = count === 0;
    this.attentionBtn.textContent = `● ${count}`;
    this.attentionBtn.title =
      count === 1
        ? 'Um terminal terminou e esta aguardando voce. Clique para ir ate ele.'
        : `${count} terminais terminaram e estao aguardando voce. Clique para percorre-los.`;
  }

  /** Terminais da sessao anterior esperando restauracao (vazio esconde). */
  setPendingSession(names: string[]): void {
    this.sessionGroup.hidden = names.length === 0;
    this.restoreBtn.textContent = `⟲ Restaurar (${names.length})`;
    this.restoreBtn.title = `Restaurar a sessao anterior: reabre nas mesmas posicoes, com shells novos:\n${names.join('\n')}`;
  }

  /** `waitingPages`: outras paginas com terminal aguardando (ganham um ●). */
  setPaging(page: number, pageCount: number, waitingPages: number[] = []): void {
    // Com abas, elas ja fazem este papel.
    this.pageGroup.hidden = pageCount <= 1 || this.layout === TABS_LAYOUT;
    const waiting = waitingPages.length > 0;
    this.pageLabel.textContent = `${page + 1}/${pageCount}${waiting ? ' ●' : ''}`;
    this.pageLabel.classList.toggle('attention', waiting);
    this.pageLabel.title = waiting
      ? `Terminal aguardando na pagina ${waitingPages.map((n) => n + 1).join(', ')}`
      : '';
    this.prevBtn.disabled = page === 0;
    this.nextBtn.disabled = page >= pageCount - 1;
  }
}

const LAYOUT_NAMES: Record<LayoutId, string> = {
  '1': 'Abas',
  '2': '2 lado a lado',
  '3': '3 paineis',
  '4': 'Grade 2x2',
  '6': 'Grade 3x2',
  '8': 'Grade 4x2',
  free: 'Area livre',
};

/** Detalhe curto no menu, a direita do nome. */
const LAYOUT_HINTS: Record<LayoutId, string> = {
  '1': 'um por vez',
  '2': 'dois por tela',
  '3': '1 grande + 2',
  '4': 'quatro por tela',
  '6': 'seis por tela',
  '8': 'oito por tela',
  free: 'arraste a vontade',
};

const LAYOUT_TITLES: Record<LayoutId, string> = {
  '1': 'abas, um painel por vez',
  '2': '2 paineis lado a lado',
  '3': '3 paineis: 1 inteiro a esquerda, 2 empilhados a direita',
  '4': '4 paineis (2x2)',
  '6': '6 paineis (3x2)',
  '8': '8 paineis (4x2)',
  free: 'Area livre: arraste e redimensione os paineis a vontade',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Miniatura do layout, desenhada a partir do mesmo template que a grade usa. */
function layoutIcon(layout: LayoutId): SVGSVGElement {
  const W = 20;
  const H = 14;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', String(W));
  svg.setAttribute('height', String(H));
  svg.classList.add('layout-icon');

  const rect = (x: number, y: number, w: number, h: number) => {
    const node = document.createElementNS(SVG_NS, 'rect');
    for (const [key, value] of Object.entries({ x, y, width: w, height: h, rx: 1 })) {
      node.setAttribute(key, String(value));
    }
    svg.append(node);
  };

  if (layout === 'free') {
    rect(0.5, 0.5, 11, 8);
    rect(8.5, 5.5, 11, 8);
    return svg;
  }
  const { cols, rows, cells } = gridTemplate(layout);
  const gap = 1.5;
  const cw = (W - 1 - gap * (cols - 1)) / cols;
  const ch = (H - 1 - gap * (rows - 1)) / rows;
  for (const cell of cells) {
    rect(
      0.5 + cell.col * (cw + gap),
      0.5 + cell.row * (ch + gap),
      cw * cell.colSpan + gap * (cell.colSpan - 1),
      ch * cell.rowSpan + gap * (cell.rowSpan - 1),
    );
  }
  return svg;
}

function pagerButton(label: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.textContent = label;
  btn.addEventListener('click', onClick);
  return btn;
}
