import type { Doc } from '../domain/docs/doc.js';
import type { Note } from '../domain/notes/note.js';
import type { TaskList } from '../domain/tasks/task-list.js';
import { formatAge } from '../domain/terminal/shell-integration.js';
import { runningSubagents } from '../domain/terminal/subagents.js';
import type { TerminalSnapshot, TerminalSpec } from '../domain/terminal/types.js';
import type { TerminalTemplate } from '../domain/workspace/template.js';
import type { WorktreeInfo } from '../domain/git/worktree.js';
import { MAX_WORKSPACES, type Workspace, type WorkspaceSummary } from '../domain/workspace/workspace.js';
import type { UsageSummary, UsageTotals } from '../domain/usage/types.js';
import { capacity, isGridLayout, layoutFor, TABS_LAYOUT, type CanvasRect, type LayoutId } from '../domain/workspace/layout.js';
import type { SavedTerminal } from '../domain/workspace/config.js';
import { emptyPaneTabs, moveTab, sortBySaved, splitOf, splitTabs, unsplit, type PaneTabs, type Split } from '../domain/workspace/pane-tabs.js';
import { defaultSettings, type Settings } from '../domain/workspace/settings.js';
import type { MultiTermApi, RecoveredFileNotice } from '../shared/contract.js';
import { CanvasBoard } from './components/canvas.js';
import { LinkLayer, type LinkPair } from './components/link-layer.js';
import { openColorMenu, paneColorVar } from './components/color-menu.js';
import { openContextMenu } from './components/context-menu.js';
import { openPalette, type PaletteItem } from './components/command-palette.js';
import { TerminalGrid } from './components/grid.js';
import { openNewTerminalDialog } from './components/new-terminal-dialog.js';
import { DocPane } from './components/doc-pane.js';
import { NotePane } from './components/note-pane.js';
import { openSettingsDialog } from './components/settings-dialog.js';
import { openAlert, openConfirm } from './components/dialogs.js';
import { openWorkspaceDialog, type WorkspaceAction, type WorkspaceRow } from './components/workspace-dialog.js';
import { openDiffDialog } from './components/diff-dialog.js';
import { isModalOpen } from './components/modal.js';
import type { Board, LinkLabel, Panel } from './components/panel.js';
import { TaskPane } from './components/task-pane.js';
import { dotStatus, stateLabel, terminalPlace, TerminalPane } from './components/terminal-pane.js';
import { AgentsPanel } from './components/agents-panel.js';
import { WorkspaceSidebar } from './components/workspace-sidebar.js';
import { Toolbar } from './components/toolbar.js';
import { TabBar } from './components/tab-bar.js';
import { UsageView } from './components/usage-view.js';
import { setHomeDir, shortenPath } from './paths.js';
import { matchShortcut, type Shortcut } from './shortcuts.js';
import { applyDocumentSettings } from './theme.js';

/**
 * Orquestra a UI: mantem a lista de paineis (terminais, notas e tarefas) em sincronia
 * com o main e repassa acoes do usuario para a API exposta pelo preload.
 */
export class App {
  private readonly panes = new Map<string, Panel>();
  /** Todos os paineis, de todos os workspaces, na ordem das abas (de criacao, ate voce arrastar). */
  private order: string[] = [];
  /** Abas divididas: pares lado a lado. */
  private splits: readonly Split[] = [];
  /** Ordem e divisoes salvas; tambem lembram dos terminais ainda nao restaurados. */
  private savedTabs: PaneTabs = emptyPaneTabs();
  private workspaces: WorkspaceSummary[] = [];
  private activeWorkspace = '';
  private readonly toolbar: Toolbar;
  private readonly grid: TerminalGrid;
  private readonly canvas: CanvasBoard;
  private readonly emptyState = document.createElement('div');
  private layout: LayoutId;
  private recentDirs: string[] = [];
  private recentCommands: string[] = [];
  private templates: TerminalTemplate[] = [];
  /** Consumo por conversa do Claude, do ultimo resumo de uso. */
  private usageBySession: Record<string, UsageTotals> = {};
  /** Terminais da sessao anterior ainda nao restaurados (vinculos podem apontar para eles). */
  private pendingTerminals: SavedTerminal[] = [];
  private readonly links: LinkLayer;
  private defaultDir = '';
  private focusedId: string | null = null;
  private readonly attention = new Set<string>();
  /** Listas com a fila ligada -> terminal que ainda tem um proximo prompt delas. */
  private readonly queues = new Map<string, string>();
  private dialogOpen = false;
  /** Documentos abertos pelo agente que voce ainda nao olhou. */
  private readonly freshDocs = new Set<string>();
  /** Foto de fundo, atras de tudo; `file` e a que esta carregada nela. */
  private readonly photo = { element: document.createElement('img'), file: null as string | null };
  private settings: Settings = defaultSettings();
  private readonly agentsPanel: AgentsPanel;
  private readonly sidebar: WorkspaceSidebar;
  private readonly tabs: TabBar;
  private readonly usageView: UsageView;
  /** Ultimo painel em foco de cada workspace: voltar a ele volta a mesma aba. */
  private readonly lastFocused = new Map<string, string>();
  /** O app foi instalado por pacote e sabe se atualizar. */
  private canUpdate = false;
  /** Redesenho da barra lateral e do painel de agentes agendado para o proximo frame. */
  private overviewsFrame = 0;
  /** O tempo dos subagentes rodando anda na barra lateral a cada segundo. */
  private subagentClock: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly api: MultiTermApi,
    layout: LayoutId,
  ) {
    this.layout = layout;
    this.canvas = new CanvasBoard((view) => this.api.setCanvasView(view), {
      create: (x, y) => this.api.createText(x, y),
      update: (id, patch) => this.api.updateText(id, patch),
      remove: (id) => void this.api.deleteText(id),
    }, {
      create: (rect) => this.api.createFrame(rect),
      update: (id, patch) => this.api.updateFrame(id, patch),
      remove: (id) => void this.api.deleteFrame(id),
    });
    this.usageView = new UsageView(() => this.api.refreshUsage());
    this.tabs = new TabBar({
      onGo: (id) => this.goTo(id),
      onClose: (id) => void this.closePane(id),
      onRename: (id) => {
        this.goTo(id);
        this.panes.get(id)?.rename();
      },
      onMove: (id, beforeId) => this.arrangeTabs(moveTab(this.arrangement, id, beforeId)),
      onMenu: (id, x, y) => this.openTabMenu(id, x, y),
    });
    this.toolbar = new Toolbar({
      onNewTerminal: () => void this.promptNewTerminal(),
      onTemplates: () => void this.openTemplates(),
      onWorkspaces: () => void this.openWorkspaces(),
      onWorkspaceColor: (anchor) => void this.pickWorkspaceColor(this.activeWorkspace, anchor),
      onNewNote: () => void this.createNote(),
      onNewTaskList: () => void this.createTaskList(),
      onOpenDoc: () => void this.pickDoc(this.focusedId),
      onLayout: (next) => this.setLayout(next),
      onPage: (delta) => this.changePage(delta),
      onNextAttention: () => this.goToNextAttention(),
      onRestoreSession: () => void this.restoreSession(),
      onDiscardSession: () => void this.discardSession(),
      onSettings: () => void this.openSettings(),
      onToggleAgents: () => this.toggleAgentsPanel(),
      onToggleSidebar: () => this.toggleSidebar(),
      onInstallUpdate: () => this.api.installUpdate(),
    }, this.tabs);
    this.agentsPanel = new AgentsPanel({
      onGo: (id) => this.goTo(id),
      onAnswer: (id, askId, answer) => this.api.answerPermission(id, askId, answer),
      onClose: () => this.toggleAgentsPanel(false),
    });
    this.sidebar = new WorkspaceSidebar({
      onSwitch: (id) => void this.switchWorkspace(id),
      onCollapse: (id, collapsed) => this.setWorkspaceCollapsed(id, collapsed),
      onNewTerminal: (id) => void this.newTerminalIn(id),
      onColor: (id, anchor) => void this.pickWorkspaceColor(id, anchor),
      onManage: () => void this.openWorkspaces(),
      onGo: (id) => this.goTo(id),
      onMove: (id) => {
        const pane = this.panes.get(id);
        if (pane) void this.movePane(pane);
      },
      onCloseTerminal: (id) => void this.closePane(id),
      onClose: () => this.toggleSidebar(false),
    });

    this.grid = new TerminalGrid(
      isGridLayout(layout) ? layout : '4',
      () => this.updatePaging(),
      (gridLayout, sizes) => this.api.setLayoutSizes(gridLayout, sizes),
    );

    const wrap = document.createElement('div');
    wrap.className = 'grid-wrap';
    this.emptyState.className = 'empty';
    this.emptyState.innerHTML =
      '<div>Nada aberto ainda.</div>' +
      '<div><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> novo terminal · <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>N</kbd> nova nota · <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> nova lista de tarefas</div>' +
      '<div><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> todos os comandos</div>';
    this.links = new LinkLayer(wrap, () => this.linkPairs());
    wrap.append(this.emptyState, this.grid.element, this.canvas.element, this.links.element);

    this.root.append(this.toolbar.element, this.sidebar.element, wrap, this.agentsPanel.element);
    this.toolbar.setLayout(layout);
    this.photo.element.className = 'app-photo';
    this.photo.element.alt = '';
    this.photo.element.hidden = true;
    document.body.prepend(this.photo.element);

    this.bindGlobalEvents();
  }

  /** A grade ou a area livre, conforme o layout escolhido. */
  private get board(): Board {
    return this.layout === 'free' ? this.canvas : this.grid;
  }

  async start(): Promise<void> {
    const state = await this.api.bootstrap();
    this.settings = state.settings;
    applyDocumentSettings(this.settings);
    void this.showPhoto();
    this.links.setEnabled(this.settings.showLinks);
    this.agentsPanel.setOpen(this.settings.agentsPanel);
    this.toolbar.setAgentsPanel(this.settings.agentsPanel);
    this.sidebar.setOpen(this.settings.sidebar);
    this.toolbar.setSidebar(this.settings.sidebar);
    this.toolbar.setUpdate(state.pendingUpdate);
    this.canUpdate = state.canUpdate;
    this.recentDirs = state.recentDirs;
    this.recentCommands = state.recentCommands;
    this.templates = state.templates;
    this.defaultDir = state.defaultDir;
    setHomeDir(state.homeDir);
    this.workspaces = state.workspaces;
    this.activeWorkspace = state.activeWorkspace;
    this.grid.setSizes(state.layoutSizes);
    this.canvas.setTexts(state.texts);
    this.canvas.setFrames(state.frames);
    this.canvas.setWorkspace(state.activeWorkspace, state.canvasView);
    for (const note of state.notes) this.addNote(note);
    for (const list of state.taskLists) this.addTaskList(list);
    for (const doc of state.docs) this.addDoc(doc);
    for (const snapshot of state.terminals) {
      this.addTerminal(snapshot, state.terminalRects[snapshot.id] ?? null);
      this.trackAttention(snapshot);
    }
    this.savedTabs = state.paneTabs;
    this.applySavedTabs();
    this.setPendingSession(state.pendingSession);
    void this.api.getUsage().then((summary) => this.applyUsageSummary(summary));
    // Vinculo para um terminal que nao existe mais (nem aberto, nem na sessao
    // anterior) nao tem como voltar: solta.
    for (const source of this.linkSources()) {
      if (source.terminalId && !this.linkLabel(source.terminalId)) source.setLink(null);
    }
    this.refreshLinks();
    this.refreshWorkspaceUi();
    this.applyLayout(state.layout);
    if (state.recoveredFiles.length > 0) void this.warnRecoveredFiles(state.recoveredFiles);
  }

  /** Arquivo de dados corrompido ou ilegivel: o main ja o guardou de lado; aqui so avisa. */
  private async warnRecoveredFiles(files: readonly RecoveredFileNotice[]): Promise<void> {
    const lines = files.map((item) => {
      const problem = item.reason === 'unreadable' ? 'nao deu para ler' : 'corrompido';
      const outcome = item.fromBackup ? 'restaurado do backup' : 'sem backup, comecou vazio';
      const kept = item.movedTo
        ? `\n  original guardado em ${item.movedTo}`
        : '\n  o original ficou onde estava e nao sera regravado ate reabrir o app';
      return `• ${item.file} (${problem}): ${outcome}${kept}`;
    });
    await openAlert('Arquivo de dados com problema', lines.join('\n'));
  }

  private setPendingSession(terminals: SavedTerminal[]): void {
    this.pendingTerminals = terminals;
    this.toolbar.setPendingSession(terminals.map((t) => t.name || t.cwd));
  }

  private async restoreSession(): Promise<void> {
    this.setPendingSession([]);
    const { terminals, terminalRects } = await this.api.restoreSession();
    if (terminals.length === 0) return;
    for (const snapshot of terminals) this.addTerminal(snapshot, terminalRects[snapshot.id] ?? null);
    this.applySavedTabs();
    // Os terminais voltam com o mesmo id: os vinculos de notas e listas reacendem.
    this.refreshLinks();
    const needed = layoutFor(this.visibleIds().length);
    if (this.layout !== TABS_LAYOUT && isGridLayout(this.layout) && capacity(needed) > capacity(this.layout)) this.setLayout(needed);
    this.sync();
    this.refreshWorkspaceUi();
    // Pode ter voltado terminal de outro workspace: o foco vai para um deste.
    const restored = new Set(terminals.map((snapshot) => snapshot.id));
    this.goTo(this.visibleIds().find((id) => restored.has(id)));
  }

  private async discardSession(): Promise<void> {
    const discarded = new Set(this.pendingTerminals.map((t) => t.id));
    this.setPendingSession([]);
    for (const source of this.linkSources()) {
      if (source.terminalId && discarded.has(source.terminalId)) source.setLink(null);
    }
    this.refreshLinks();
    await this.api.discardSession();
  }

  private bindGlobalEvents(): void {
    // Uma assinatura so para o output de todos os terminais, roteada pelo id.
    this.api.onTerminalData((batch) => {
      for (const [id, data, seq] of batch) {
        const pane = this.panes.get(id);
        if (pane instanceof TerminalPane) pane.write(data, seq);
        // Sem painel ninguem vai desenhar: confirma ja, senao o pty pausaria.
        else this.api.ackOutput(id, data.length);
      }
    });
    this.api.onTerminalUpdate((snapshot) => {
      const pane = this.panes.get(snapshot.id);
      const renamed = pane instanceof TerminalPane && pane.name !== snapshot.name;
      const moved = pane instanceof TerminalPane && pane.workspaceId !== snapshot.workspaceId;
      const conversation = pane instanceof TerminalPane && pane.info.claudeSession !== snapshot.claudeSession;
      if (pane instanceof TerminalPane) pane.update(snapshot);
      // `/clear` ou `/resume` no Claude: o consumo passa a ser o da conversa nova.
      if (conversation) this.applyUsage(pane);
      for (const source of this.linkSources()) {
        if (source instanceof TaskPane) source.onTerminalState(snapshot.id, snapshot.agent);
      }
      this.refreshOverviews();
      this.trackAttention(snapshot);
      // A linha do vinculo pinta o estado do terminal (aguardando/pedido).
      this.links.invalidate();
      // O 🔗 das notas e listas mostra o nome do terminal.
      if (renamed) this.refreshLinks();
      if (moved) this.dropSplit(snapshot.id);
      if (moved) this.sync();
    });
    this.api.onTerminalClose((id) => this.removePane(id));
    this.api.onUsageUpdate((summary) => this.applyUsageSummary(summary));
    this.api.onDocChanged((id) => {
      const pane = this.panes.get(id);
      if (pane instanceof DocPane) void pane.reload();
    });
    this.api.onDocWritten((terminalId, path) => void this.showWrittenDoc(terminalId, path));
    this.api.onUpdateReady((version) => this.toolbar.setUpdate(version));
    // Clicou na notificacao do sistema: vai ate o terminal.
    this.api.onFocusTerminal((id) => this.goTo(id));
    this.api.onWorktreeStatus((id, status) => {
      const pane = this.panes.get(id);
      if (pane instanceof TerminalPane) pane.setGitStatus(status);
    });

    // Voltar para a janela ja conta como "vi o terminal em foco".
    window.addEventListener('focus', () => {
      if (this.focusedId) this.acknowledge(this.focusedId);
    });

    window.addEventListener('keydown', (event) => {
      if (event.key === 'Alt') document.body.classList.add('show-indexes');
      // Com um dialogo aberto, a tecla e dele: Ctrl+Shift+W nao fecha o painel atras.
      if (isModalOpen()) return;
      const shortcut = matchShortcut(event, this.isTypingInTerminal(event));
      if (!shortcut) return;
      event.preventDefault();
      this.runShortcut(shortcut);
    });
    // Segurar Alt mostra o numero de cada painel (Alt+N vai direto para ele).
    const hideIndexes = () => document.body.classList.remove('show-indexes');
    window.addEventListener('keyup', (event) => {
      if (event.key === 'Alt') hideIndexes();
    });
    window.addEventListener('blur', hideIndexes);
    // Historico de cada terminal salvo para restaurar a sessao: de tempos em
    // tempos (so quem teve output) e ao fechar a janela (todos).
    setInterval(() => this.saveHistories(false), 60_000);
    window.addEventListener('beforeunload', () => this.saveHistories(true));
    // "ha 5 min" esperando: anda sozinho, sem update do main.
    setInterval(() => {
      const now = Date.now();
      for (const pane of this.terminalPanes(true)) pane.renderMeta(now);
      this.refreshOverviews();
    }, 30_000);
  }

  private runShortcut(shortcut: Shortcut): void {
    switch (shortcut.kind) {
      case 'new-terminal': return void this.promptNewTerminal();
      case 'new-note': return void this.createNote();
      case 'new-task-list': return void this.createTaskList();
      case 'open-doc': return void this.pickDoc(this.focusedId);
      case 'settings': return void this.openSettings();
      case 'palette': return void this.openCommandPalette();
      case 'next-attention': return this.goToNextAttention();
      case 'workspaces': return void this.openWorkspaces();
      case 'agents-panel': return this.toggleAgentsPanel();
      case 'sidebar': return this.toggleSidebar();
      case 'help': return void openAlert('Atalhos de teclado', SHORTCUTS_HELP);
      case 'focus-index': return this.goTo(this.visibleIds()[shortcut.index]);
      case 'focus-step': return this.stepFocus(shortcut.delta);
      case 'close-pane':
        if (this.focusedId) void this.closePane(this.focusedId);
        return;
      case 'maximize-pane':
        if (this.focusedId) this.toggleMaximize(this.focusedId);
        return;
      case 'split-tab':
        if (this.focusedId) void this.toggleSplit(this.focusedId);
        return;
      case 'rename-pane':
        if (this.focusedId) this.panes.get(this.focusedId)?.rename();
        return;
    }
  }

  /** Traz o painel para a tela (pagina/vista) e da foco a ele. */
  private goTo(id: string | undefined): void {
    const pane = id ? this.panes.get(id) : undefined;
    if (!pane) return;
    // Painel de outro workspace: troca para ele antes.
    if (pane.workspaceId !== this.activeWorkspace) {
      void this.switchWorkspace(pane.workspaceId, pane.id);
      return;
    }
    this.board.revealPane(pane.id);
    this.focus(pane.id);
  }

  private stepFocus(delta: 1 | -1): void {
    const visible = this.visibleIds();
    if (visible.length === 0) return;
    const current = this.focusedId ? visible.indexOf(this.focusedId) : -1;
    const next = current < 0
      ? (delta > 0 ? 0 : visible.length - 1)
      : (current + delta + visible.length) % visible.length;
    this.goTo(visible[next]);
  }

  /** Paineis do workspace em uso, na ordem das abas. */
  private visibleIds(): string[] {
    return this.order.filter((id) => this.panes.get(id)?.workspaceId === this.activeWorkspace);
  }

  private workspaceName(id: string): string {
    return this.workspaces.find((w) => w.id === id)?.name ?? '?';
  }

  /** Poe os paineis abertos na ordem salva e refaz as divisoes dos que estao abertos. */
  private applySavedTabs(): void {
    this.order = sortBySaved(this.order, this.savedTabs.order);
    this.splits = this.savedTabs.splits.filter((pair) => pair.every((id) => this.panes.has(id)));
  }

  private get arrangement(): PaneTabs {
    return { order: this.order, splits: this.splits };
  }

  /** Nova ordem ou divisao, por acao do usuario: reflete na tela e salva. */
  private arrangeTabs({ order, splits }: PaneTabs): void {
    this.order = [...order];
    this.splits = splits;
    this.saveTabs();
    this.sync();
  }

  private saveTabs(): void {
    // Terminais esperando a restauracao guardam o lugar e a divisao deles.
    const pending = new Set(this.pendingTerminals.map((terminal) => terminal.id));
    this.savedTabs = {
      order: [...this.order, ...this.savedTabs.order.filter((id) => pending.has(id) && !this.panes.has(id))],
      splits: [
        ...this.splits,
        ...this.savedTabs.splits.filter((pair) =>
          pair.some((id) => pending.has(id)) && !pair.some((id) => splitOf(this.splits, id))),
      ],
    };
    this.api.setPaneTabs(this.savedTabs);
  }

  /** O painel fechou ou foi para outro workspace: o vizinho dele volta a ocupar a aba inteira. */
  private dropSplit(id: string): void {
    if (!splitOf(this.splits, id)) return;
    this.splits = unsplit(this.splits, id);
    this.saveTabs();
  }

  /** Divide a aba com outra (pergunta qual, ou abre um terminal novo); ja dividida, desfaz. */
  private async toggleSplit(id: string): Promise<void> {
    if (this.dialogOpen || this.layout !== TABS_LAYOUT) return;
    if (splitOf(this.splits, id)) {
      this.arrangeTabs({ order: this.order, splits: unsplit(this.splits, id) });
      this.goTo(id);
      return;
    }
    const pane = this.panes.get(id);
    if (!pane) return;
    const items: PaletteItem[] = this.visibleIds().filter((other) => other !== id).map((other) => ({
      label: paneLabel(this.panes.get(other)!),
      detail: paneDetail(this.panes.get(other)!),
      attention: this.attention.has(other),
      run: () => this.splitWith(id, other),
    }));
    items.push({ label: 'Novo terminal…', run: () => void this.splitWithNew(id) });
    this.dialogOpen = true;
    let chosen: PaletteItem | null = null;
    try {
      chosen = await openPalette(items, `Mostrar o que ao lado de "${paneLabel(pane)}"?`);
    } finally {
      this.dialogOpen = false;
    }
    if (chosen) chosen.run();
    else this.goTo(id);
  }

  private async splitWithNew(id: string): Promise<void> {
    const before = new Set(this.order);
    await this.promptNewTerminal();
    const created = this.order.find((other) => !before.has(other));
    if (created) this.splitWith(id, created);
  }

  private splitWith(left: string, right: string): void {
    if (this.panes.get(left)?.workspaceId !== this.panes.get(right)?.workspaceId) return;
    this.arrangeTabs(splitTabs(this.arrangement, left, right));
    this.goTo(right);
  }

  private openTabMenu(id: string, x: number, y: number): void {
    const pane = this.panes.get(id);
    if (!pane) return;
    const split = splitOf(this.splits, id) !== null;
    openContextMenu(x, y, [
      { label: split ? 'Desfazer a divisao' : 'Dividir a aba com…', hint: 'Ctrl+Shift+D', run: () => void this.toggleSplit(id) },
      { label: 'Renomear', hint: 'F2', disabled: pane instanceof DocPane, run: () => {
        this.goTo(id);
        pane.rename();
      } },
      ...(pane instanceof TerminalPane ? [{ label: 'Cor…', run: () => {
        this.goTo(id);
        void pane.pickColor();
      } }] : []),
      { label: 'Mover para outro workspace…', disabled: this.workspaces.length < 2, run: () => void this.movePane(pane) },
      null,
      { label: 'Fechar', hint: 'Ctrl+Shift+W', danger: true, run: () => void this.closePane(id) },
    ]);
  }

  private async pickWorkspaceColor(id: string, anchor: HTMLElement): Promise<void> {
    const workspace = this.workspaces.find((w) => w.id === id);
    const color = workspace && await openColorMenu(anchor, workspace.color, true);
    if (!color) return;
    this.workspaces = this.workspaces.map((w) => (w.id === id ? { ...w, color } : w));
    this.api.setWorkspaceColor(id, color);
    this.refreshWorkspaceUi();
  }

  /** Nome na barra, e o ponto quando algum terminal de outro workspace aguarda. */
  private refreshWorkspaceUi(): void {
    const elsewhere = [...this.attention].some((id) => this.panes.get(id)?.workspaceId !== this.activeWorkspace);
    const active = this.workspaces.find((w) => w.id === this.activeWorkspace);
    this.toolbar.setWorkspace(active?.name ?? '?', active?.color ?? 'blue', elsewhere);
    this.refreshOverviews();
  }

  private saveHistories(force: boolean): void {
    for (const pane of this.terminalPanes(true)) {
      const history = pane.takeHistory(force);
      if (history !== null) this.api.saveScrollback(pane.id, history);
    }
  }

  /** Abre/fecha o painel de agentes (e lembra a escolha). */
  private toggleAgentsPanel(open = !this.agentsPanel.open): void {
    if (open === this.settings.agentsPanel && open === this.agentsPanel.open) return;
    this.applySettings({ ...this.settings, agentsPanel: open });
    this.refreshOverviews();
  }

  /** Abre/fecha a barra lateral de workspaces (e lembra a escolha). */
  private toggleSidebar(open = !this.sidebar.open): void {
    if (open === this.sidebar.open) return;
    this.applySettings({ ...this.settings, sidebar: open });
    this.refreshOverviews();
  }

  private setWorkspaceCollapsed(id: string, collapsed: boolean): void {
    // Aproveita para esquecer os workspaces que ja foram apagados.
    const others = this.settings.collapsedWorkspaces.filter((other) =>
      other !== id && this.workspaces.some((workspace) => workspace.id === other));
    // Nao e aparencia: salva sem passar pelo applySettings, que refaria todos os paineis.
    this.settings = { ...this.settings, collapsedWorkspaces: collapsed ? [...others, id] : others };
    this.api.setSettings(this.settings);
    this.refreshOverviews();
  }

  /** Terminal novo nasce no workspace em uso: troca para o pedido antes. */
  private async newTerminalIn(workspaceId: string): Promise<void> {
    if (workspaceId !== this.activeWorkspace) await this.switchWorkspace(workspaceId);
    await this.promptNewTerminal();
  }

  private renderTabs(): void {
    const shown = new Set(this.board.visiblePanes().map((pane) => pane.id));
    this.tabs.render(this.visibleIds().map((id) => {
      const pane = this.panes.get(id)!;
      const terminal = pane instanceof TerminalPane ? pane.info : null;
      return {
        id,
        label: paneLabel(pane),
        detail: terminal ? [stateLabel(terminal), terminalPlace(terminal)].join('\n') : paneDetail(pane),
        mark: terminal ? { status: dotStatus(terminal) } : { glyph: paneGlyph(pane) },
        color: terminal?.color ?? null,
        active: shown.has(id),
        focused: id === this.focusedId,
        split: splitSide(splitOf(this.splits, id), id),
        attention: this.attention.has(id),
        fresh: this.freshDocs.has(id),
      };
    }));
  }

  private renderSidebar(): void {
    const terminals = this.terminalPanes(true);
    if (!this.subagentClock && terminals.some((pane) => runningSubagents(pane.info.subagents) > 0)) {
      this.subagentClock = setTimeout(() => {
        this.subagentClock = null;
        this.refreshOverviews();
      }, 1000);
    }
    this.sidebar.render(this.workspaces.map((workspace) => ({
      id: workspace.id,
      name: workspace.name,
      color: workspace.color,
      active: workspace.id === this.activeWorkspace,
      collapsed: this.settings.collapsedWorkspaces.includes(workspace.id),
      terminals: terminals.filter((pane) => pane.workspaceId === workspace.id).map((pane) => ({
        info: pane.info,
        focused: pane.id === this.focusedId,
        dotStatus: dotStatus(pane.info),
        stateLabel: stateLabel(pane.info),
        place: terminalPlace(pane.info),
      })),
    })));
  }

  /** Redesenha a barra lateral e o painel de agentes no proximo frame (varios updates viram um). */
  private refreshOverviews(): void {
    const tabs = this.layout === TABS_LAYOUT;
    if ((!tabs && !this.agentsPanel.open && !this.sidebar.open) || this.overviewsFrame) return;
    this.overviewsFrame = requestAnimationFrame(() => {
      this.overviewsFrame = 0;
      if (this.layout === TABS_LAYOUT) this.renderTabs();
      if (this.sidebar.open) this.renderSidebar();
      if (!this.agentsPanel.open) return;
      this.agentsPanel.render(this.terminalPanes(true).map((pane) => ({
        info: pane.info,
        workspace: pane.workspaceId === this.activeWorkspace ? null : this.workspaceName(pane.workspaceId),
        usage: pane.usageText,
        dotStatus: dotStatus(pane.info),
        stateLabel: stateLabel(pane.info),
      })));
    });
  }

  /**
   * Passa a mostrar outro workspace: os paineis dele, com o layout, as
   * proporcoes e a vista dele. Os terminais que saem de vista continuam
   * rodando (e avisando). `focusId` = painel a focar depois.
   */
  private async switchWorkspace(id: string, focusId?: string): Promise<void> {
    this.canvas.flushView();
    if (id !== this.activeWorkspace) this.applyWorkspace(await this.api.switchWorkspace(id));
    const ids = this.visibleIds();
    const target = focusId ?? [this.focusedId, this.lastFocused.get(id)].find((last) => last && ids.includes(last)) ?? ids[0];
    if (target) this.goTo(target);
  }

  private applyWorkspace(workspace: Workspace): void {
    this.activeWorkspace = workspace.id;
    if (this.focusedId && this.panes.get(this.focusedId)?.workspaceId !== workspace.id) {
      this.panes.get(this.focusedId)?.setFocused(false);
      this.focusedId = null;
    }
    this.grid.setSizes(workspace.layoutSizes);
    this.canvas.setWorkspace(workspace.id, workspace.canvasView);
    this.applyLayout(workspace.layout);
    this.refreshLinks();
    this.refreshWorkspaceUi();
  }

  /** Gerenciador de workspaces: trocar, criar, e ✎/🗑 em cada um. */
  private async openWorkspaces(): Promise<void> {
    if (this.dialogOpen) return;
    const rows: WorkspaceRow[] = this.workspaces.map((workspace) => {
      const ids = this.order.filter((id) => this.panes.get(id)?.workspaceId === workspace.id);
      return {
        id: workspace.id,
        name: workspace.name,
        active: workspace.id === this.activeWorkspace,
        terminals: ids.filter((id) => this.panes.get(id) instanceof TerminalPane).length,
        panes: ids.length,
        waiting: ids.filter((id) => this.attention.has(id)).length,
      };
    });
    this.dialogOpen = true;
    let action: WorkspaceAction | null;
    try {
      action = await openWorkspaceDialog(rows, this.workspaces.length < MAX_WORKSPACES);
    } finally {
      this.dialogOpen = false;
    }
    switch (action?.kind) {
      case 'switch': return this.switchWorkspace(action.id);
      case 'create': return this.createWorkspace(action.name);
      case 'rename': return this.renameWorkspace(action.id, action.name);
      case 'delete': return this.deleteWorkspace(action.id);
      default:
        if (this.focusedId) this.panes.get(this.focusedId)?.focus();
    }
  }

  /** O que a paleta geral oferece sobre workspaces. */
  private workspaceActions(): PaletteItem[] {
    const items: PaletteItem[] = [
      { label: 'Workspaces: trocar, criar, renomear, apagar…', hint: 'Ctrl+Shift+O', run: () => void this.openWorkspaces() },
    ];
    const focused = this.focusedId ? this.panes.get(this.focusedId) : undefined;
    if (focused && this.workspaces.length > 1) {
      items.push({ label: `Mover "${paneLabel(focused)}" para outro workspace…`, run: () => void this.movePane(focused) });
    }
    return items;
  }

  private async createWorkspace(name: string): Promise<void> {
    const workspace = await this.api.createWorkspace(name);
    if (!workspace) {
      await openAlert('Limite de workspaces atingido', 'Apague um workspace antes de criar outro.');
      return;
    }
    this.workspaces = [...this.workspaces, { id: workspace.id, name: workspace.name, color: workspace.color }];
    await this.switchWorkspace(workspace.id);
  }

  private async renameWorkspace(id: string, name: string): Promise<void> {
    this.workspaces = await this.api.renameWorkspace(id, name);
    this.refreshWorkspaceUi();
  }

  /**
   * Apaga um workspace e tudo dele (a confirmacao ja foi feita na lista). Se
   * era o em uso, o main passa a usar outro e a tela vai junto.
   */
  private async deleteWorkspace(id: string): Promise<void> {
    this.canvas.flushView();
    const wasActive = id === this.activeWorkspace;
    const panes = this.order.map((paneId) => this.panes.get(paneId)!).filter((pane) => pane.workspaceId === id);
    const next = await this.api.deleteWorkspace(id);
    if (!next) return;
    // Terminais saem pelo evento de fechamento; notas e listas o main ja apagou.
    for (const pane of panes) if (!(pane instanceof TerminalPane)) this.removePane(pane.id);
    this.canvas.forgetWorkspace(id);
    this.workspaces = this.workspaces.filter((w) => w.id !== id);
    if (!wasActive) {
      this.refreshWorkspaceUi();
      return;
    }
    this.applyWorkspace(next);
    const first = this.visibleIds()[0];
    if (first) this.goTo(first);
  }

  /** Leva um painel para outro workspace (ele some daqui e aparece la). */
  private async movePane(pane: Panel): Promise<void> {
    const targets = this.workspaces.filter((w) => w.id !== pane.workspaceId);
    if (this.dialogOpen || targets.length === 0) return;
    this.dialogOpen = true;
    let chosen: PaletteItem | null = null;
    try {
      chosen = await openPalette(targets.map((workspace) => ({
        label: workspace.name,
        run: () => {
          if (pane instanceof TerminalPane) void this.api.moveTerminalToWorkspace(pane.id, workspace.id);
          else if (pane instanceof NotePane || pane instanceof TaskPane || pane instanceof DocPane) pane.moveToWorkspace(workspace.id);
        },
      })), `Mover "${paneLabel(pane)}" para qual workspace?`);
    } finally {
      this.dialogOpen = false;
    }
    if (!chosen) return;
    chosen.run();
    // O terminal sai quando o update chegar; nota e lista ja mudaram aqui.
    if (!(pane instanceof TerminalPane)) {
      this.dropSplit(pane.id);
      this.sync();
    }
  }

  private async openCommandPalette(): Promise<void> {
    if (this.dialogOpen) return;
    this.dialogOpen = true;
    const visible = this.visibleIds();
    const items: PaletteItem[] = visible.map((id, index) => {
      const pane = this.panes.get(id)!;
      return {
        label: paneLabel(pane),
        detail: paneDetail(pane),
        hint: index < 9 ? `Alt+${index + 1}` : undefined,
        attention: this.attention.has(id),
        run: () => this.goTo(id),
      };
    });
    // Paineis dos outros workspaces tambem: escolher um troca para la.
    for (const id of this.order) {
      const pane = this.panes.get(id)!;
      if (pane.workspaceId === this.activeWorkspace) continue;
      items.push({
        label: paneLabel(pane),
        detail: `▤ ${this.workspaceName(pane.workspaceId)} · ${paneDetail(pane)}`,
        attention: this.attention.has(id),
        run: () => this.goTo(id),
      });
    }
    const focused = this.focusedId;
    items.push(
      { label: 'Novo terminal', hint: 'Ctrl+Shift+T', run: () => void this.promptNewTerminal() },
      { label: 'Nova nota', hint: 'Ctrl+Shift+N', run: () => void this.createNote() },
      { label: 'Nova lista de tarefas', hint: 'Ctrl+Shift+L', run: () => void this.createTaskList() },
      { label: 'Abrir documento (.md) do projeto…', hint: 'Ctrl+Shift+E', run: () => void this.pickDoc(focused) },
    );
    if (this.attention.size > 0) {
      items.push({ label: 'Proximo terminal aguardando', hint: 'Ctrl+Shift+A', attention: true, run: () => this.goToNextAttention() });
    }
    if (focused) {
      items.push(
        { label: 'Maximizar / restaurar painel em foco', hint: 'Ctrl+Shift+M', run: () => this.toggleMaximize(focused) },
        ...(this.layout === TABS_LAYOUT ? [{
          label: splitOf(this.splits, focused) ? 'Desfazer a divisao da aba' : 'Dividir a aba com outro painel…',
          hint: 'Ctrl+Shift+D',
          run: () => void this.toggleSplit(focused),
        }] : []),
        { label: 'Fechar painel em foco', hint: 'Ctrl+Shift+W', run: () => void this.closePane(focused) },
      );
    }
    items.push(...this.templateItems());
    for (const workspace of this.workspaces) {
      if (workspace.id !== this.activeWorkspace) {
        items.push({ label: `Workspace: ${workspace.name}`, run: () => void this.switchWorkspace(workspace.id) });
      }
    }
    items.push(...this.workspaceActions());
    for (const template of this.templates) {
      items.push({ label: `Apagar template: ${template.name}`, run: () => void this.deleteTemplate(template) });
    }
    const focusedPane = focused ? this.panes.get(focused) : undefined;
    for (const pane of this.terminalPanes(true)) {
      const ask = pane.info.pendingPermission;
      if (!ask) continue;
      const what = `${ask.tool} em "${pane.name}"`;
      items.push({ label: `Permitir ${what}`, detail: ask.summary, attention: true, run: () => this.api.answerPermission(pane.id, ask.id, 'allow') });
      items.push({ label: `Negar ${what}`, detail: ask.summary, run: () => this.api.answerPermission(pane.id, ask.id, 'deny') });
    }
    items.push({
      label: this.agentsPanel.open ? 'Fechar o painel de agentes' : 'Abrir o painel de agentes',
      hint: 'Ctrl+Shift+G',
      run: () => this.toggleAgentsPanel(),
    });
    items.push({
      label: this.sidebar.open ? 'Fechar a barra lateral' : 'Abrir a barra lateral',
      hint: 'Ctrl+Shift+B',
      run: () => this.toggleSidebar(),
    });
    if (focusedPane instanceof TerminalPane) {
      items.push({ label: `Buscar em "${focusedPane.name}"`, hint: 'Ctrl+Shift+F', run: () => focusedPane.openSearch() });
      items.push({ label: `Cor de "${focusedPane.name}"`, run: () => void focusedPane.pickColor() });
      items.push({ label: `Abrir "${focusedPane.name}" no editor`, run: () => void this.openInEditor(focusedPane.id) });
      items.push({ label: `Duplicar "${focusedPane.name}"`, run: () => void this.duplicateTerminal(focusedPane.id) });
      if (focusedPane.info.worktree) {
        items.push({ label: `Diff do worktree de "${focusedPane.name}"`, run: () => void this.showDiff(focusedPane.id) });
        items.push({ label: `Fechar "${focusedPane.name}" e remover o worktree`, run: () => void this.closePane(focusedPane.id) });
      }
    }
    if (focusedPane instanceof NotePane || focusedPane instanceof TaskPane) {
      items.push({ label: `Vincular "${paneLabel(focusedPane)}" a um terminal`, run: () => void this.pickLink(focusedPane.id) });
    }
    if (focusedPane instanceof TaskPane) {
      const label = focusedPane.queueRunning ? 'Parar a fila' : 'Ligar a fila';
      items.push({ label: `${label} de "${paneLabel(focusedPane)}"`, run: () => void focusedPane.toggleQueue() });
    }
    if (this.pendingTerminals.length > 0) {
      items.push({ label: `Restaurar sessao anterior (${this.pendingTerminals.length})`, run: () => void this.restoreSession() });
    }
    if (this.layout === 'free') {
      items.push({ label: 'Novo grupo na area livre', run: () => void this.canvas.createGroup() });
    }
    for (const layout of LAYOUT_NAMES) {
      items.push({ label: `Layout: ${layout.name}`, run: () => this.setLayout(layout.id) });
    }
    items.push({ label: 'Consumo de tokens do Claude', run: () => void this.openSettings() });
    items.push({ label: 'Configuracoes', hint: 'Ctrl+,', run: () => void this.openSettings() });
    items.push({ label: 'Atalhos de teclado', hint: 'F1', run: () => void openAlert('Atalhos de teclado', SHORTCUTS_HELP) });

    let chosen: PaletteItem | null = null;
    try {
      chosen = await openPalette(items, 'Ir para um painel ou executar um comando…');
    } finally {
      this.dialogOpen = false;
    }
    // Fechou sem escolher (Esc): o foco volta para onde estava. Escolhendo, quem
    // decide o foco e a acao (que pode ter aberto outro dialogo).
    if (!chosen) {
      if (focused) this.panes.get(focused)?.focus();
      return;
    }
    chosen.run();
  }

  /**
   * Manda texto de uma nota/tarefa ao terminal vinculado a ela. Sem vinculo
   * (ou com `pick`), pergunta qual — e a escolha vira o vinculo. Devolve o
   * nome do terminal, ou `null` se nao mandou.
   */
  private async sendToTerminal(sourceId: string, text: string, pick: boolean): Promise<string | null> {
    const source = this.panes.get(sourceId);
    if (!(source instanceof NotePane || source instanceof TaskPane)) return null;
    const linked = source.terminalId ? this.panes.get(source.terminalId) : undefined;
    let target = linked instanceof TerminalPane && !pick ? linked : null;
    if (!target) {
      const terminals = this.terminalPanes();
      if (terminals.length === 0) {
        await openAlert('Nenhum terminal aberto', 'Abra um terminal neste workspace para receber o texto.');
        return null;
      }
      target = await this.pickTerminal(terminals, `Enviar para (e vincular "${paneLabel(source)}" a) qual terminal?`);
      if (!target) return null;
      this.setLink(source.id, target.id);
    }
    // So devolve depois do texto sair: a fila avisa o main logo em seguida.
    await target.send(text);
    return target.name;
  }

  /** Junta as filas de todas as listas: o terminal tem proximo prompt se alguma tiver. */
  private setQueue(listId: string, terminalId: string | null, hasNext: boolean): void {
    const before = this.queues.get(listId) ?? null;
    if (terminalId && hasNext) this.queues.set(listId, terminalId);
    else this.queues.delete(listId);
    for (const id of new Set([before, terminalId])) {
      if (!id) continue;
      this.api.setTerminalQueued(id, [...this.queues.values()].includes(id));
    }
  }

  /** Clique no 🔗 (ou paleta): escolher o terminal, ou remover o vinculo. */
  private async pickLink(sourceId: string): Promise<void> {
    const source = this.panes.get(sourceId);
    if (!(source instanceof NotePane || source instanceof TaskPane) || this.dialogOpen) return;
    const current = source.terminalId;
    const items: PaletteItem[] = this.terminalPanes().map((pane) => ({
      label: pane.name,
      detail: (pane.id === current ? '✓ vinculado · ' : '') + paneDetail(pane),
      attention: this.attention.has(pane.id),
      run: () => this.setLink(sourceId, pane.id),
    }));
    if (current) items.push({ label: 'Remover vinculo', run: () => this.setLink(sourceId, null) });
    if (items.length === 0) {
      await openAlert('Nenhum terminal aberto', 'Abra um terminal neste workspace para vincular.');
      return;
    }
    this.dialogOpen = true;
    let chosen: PaletteItem | null = null;
    try {
      chosen = await openPalette(items, `Vincular "${paneLabel(source)}" a qual terminal?`);
    } finally {
      this.dialogOpen = false;
    }
    chosen?.run();
    source.focus();
  }

  /**
   * Mousedown no 🔗: soltar sem mexer e um clique (abre a lista); arrastar
   * puxa uma linha que vincula ao terminal onde for solta.
   */
  private beginLinkGesture(sourceId: string, start: MouseEvent): void {
    const chip = (start.currentTarget as HTMLElement).getBoundingClientRect();
    const from = { x: chip.left + chip.width / 2, y: chip.top + chip.height / 2 };
    let dragging = false;
    let hover: TerminalPane | null = null;

    const setHover = (pane: TerminalPane | null) => {
      if (pane === hover) return;
      hover?.element.classList.remove('link-target');
      hover = pane;
      hover?.element.classList.add('link-target');
    };
    const move = (event: MouseEvent) => {
      if (!dragging && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 5) return;
      dragging = true;
      document.body.classList.add('linking');
      this.links.setDraft(from, { x: event.clientX, y: event.clientY });
      setHover(this.terminalAt(event.clientX, event.clientY));
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.classList.remove('linking');
      this.links.setDraft(null);
      const target = hover;
      setHover(null);
      if (!dragging) void this.pickLink(sourceId);
      else if (target) this.setLink(sourceId, target.id);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  private terminalAt(x: number, y: number): TerminalPane | null {
    const node = document.elementFromPoint(x, y)?.closest<HTMLElement>('.pane');
    const pane = node?.dataset.id ? this.panes.get(node.dataset.id) : undefined;
    return pane instanceof TerminalPane ? pane : null;
  }

  private setLink(sourceId: string, terminalId: string | null): void {
    const source = this.panes.get(sourceId);
    if (!(source instanceof NotePane || source instanceof TaskPane)) return;
    source.setLink(terminalId);
    this.refreshLinks();
  }

  /** Atualiza o 🔗 de todas as notas e listas (nome do terminal, aberto ou nao). */
  private refreshLinks(): void {
    for (const source of this.linkSources()) {
      source.showLink(source.terminalId ? this.linkLabel(source.terminalId) : null);
    }
    this.links.invalidate();
  }

  private linkLabel(terminalId: string): LinkLabel | null {
    const pane = this.panes.get(terminalId);
    if (pane instanceof TerminalPane) return { name: pane.name, open: true };
    const saved = this.pendingTerminals.find((t) => t.id === terminalId);
    return saved ? { name: saved.name || shortenPath(saved.cwd), open: false } : null;
  }

  /**
   * Para a camada de linhas: cada nota/lista vinculada a um terminal aberto.
   * So na area livre — na grade os paineis sao vizinhos fixos e a linha
   * cruzaria o conteudo; la o 🔗 com o nome basta.
   */
  private linkPairs(): LinkPair[] {
    if (this.layout !== 'free') return [];
    const pairs: LinkPair[] = [];
    for (const source of this.linkSources()) {
      const target = source.terminalId ? this.panes.get(source.terminalId) : undefined;
      if (!(target instanceof TerminalPane)) continue;
      const { notice, needsAttention, color } = target.info;
      pairs.push({
        from: source.element,
        to: target.element,
        tone: notice ? 'notice' : needsAttention ? 'attention' : 'normal',
        ...(color ? { color: paneColorVar(color) } : {}),
      });
    }
    return pairs;
  }

  private linkSources(): Array<NotePane | TaskPane> {
    return [...this.panes.values()].filter((pane): pane is NotePane | TaskPane =>
      pane instanceof NotePane || pane instanceof TaskPane);
  }

  /** Terminais do workspace em uso (os que da para vincular); `all` = de todos. */
  private terminalPanes(all = false): TerminalPane[] {
    return (all ? this.order : this.visibleIds())
      .map((id) => this.panes.get(id))
      .filter((pane): pane is TerminalPane => pane instanceof TerminalPane);
  }

  /** Paleta so com os terminais; devolve o escolhido (`null` se cancelar). */
  private async pickTerminal(terminals: TerminalPane[], placeholder: string): Promise<TerminalPane | null> {
    if (this.dialogOpen) return null;
    const origin = this.focusedId;
    const chosen: { pane: TerminalPane | null } = { pane: null };
    this.dialogOpen = true;
    try {
      const item = await openPalette(terminals.map((pane) => ({
        label: pane.name,
        detail: paneDetail(pane),
        attention: this.attention.has(pane.id),
        run: () => {
          chosen.pane = pane;
        },
      })), placeholder);
      item?.run();
    } finally {
      this.dialogOpen = false;
    }
    // Quem pediu o envio (nota/lista) continua com o foco.
    if (origin) this.panes.get(origin)?.focus();
    return chosen.pane;
  }

  /**
   * Ctrl+T dentro do xterm pertence ao shell/agente; so intercepta quando o
   * foco nao esta em um terminal.
   */
  private isTypingInTerminal(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null;
    return Boolean(target?.closest('.pane-body:not(.note-body):not(.tasks-body):not(.doc-body)'));
  }

  private async promptNewTerminal(initial?: TerminalTemplate): Promise<void> {
    if (this.dialogOpen) return;
    this.dialogOpen = true;
    try {
      const result = await openNewTerminalDialog(this.api, {
        recentDirs: this.recentDirs,
        defaultDir: this.defaultDir,
        recentCommands: this.recentCommands,
        templates: this.templates,
        ...(initial ? { initial } : {}),
      });
      if (!result) return;
      const snapshot = await this.openTerminal(result.spec, result.worktreeBranch);
      if (snapshot && result.saveAsTemplate) {
        // Sem nome digitado, o template leva o nome que o terminal ganhou.
        // Com worktree, guarda o diretorio escolhido, nao a pasta criada.
        this.templates = await this.api.saveTemplate({
          name: snapshot.name,
          cwd: snapshot.worktree ? result.spec.cwd : snapshot.cwd,
          command: snapshot.command ?? '',
          color: snapshot.color,
          worktree: snapshot.worktree !== null,
        });
      }
    } finally {
      this.dialogOpen = false;
    }
  }

  /** Cria o terminal; `null` se o main recusar (ex.: o git nao criou o worktree). */
  private async openTerminal(spec: TerminalSpec, worktreeBranch: string | null = null): Promise<TerminalSnapshot | null> {
    let snapshot: TerminalSnapshot;
    try {
      snapshot = await this.api.createTerminal(spec, worktreeBranch ?? undefined);
    } catch (error) {
      await openAlert('Nao foi possivel abrir o terminal', ipcErrorMessage(error));
      return null;
    }
    this.rememberDir(snapshot.worktree ? snapshot.worktree.repo : snapshot.cwd);
    if (snapshot.command) {
      this.recentCommands = [snapshot.command, ...this.recentCommands.filter((c) => c !== snapshot.command)].slice(0, 8);
    }
    this.addTerminal(snapshot);
    this.showNew(snapshot.id);
    return snapshot;
  }

  /**
   * Outro terminal igual: nome, comando, cor e o diretorio em que o shell esta
   * agora. Um `claude` ganha conversa nova; um terminal de worktree abre no
   * mesmo worktree (o main reaproveita o da branch).
   */
  private async duplicateTerminal(id: string): Promise<void> {
    const pane = this.panes.get(id);
    if (!(pane instanceof TerminalPane)) return;
    const { name, cwd, command, color, shell, worktree } = pane.info;
    await this.openTerminal(
      { name: `${name} (copia)`, cwd: worktree ? worktree.repo : cwd, shell, command: command ?? '', color },
      worktree ? worktree.branch : null,
    );
  }

  /** Um item de paleta por template: abre o terminal direto, sem dialogo. */
  private templateItems(): PaletteItem[] {
    return this.templates.map((template) => ({
      label: `Novo: ${template.name}`,
      detail: shortenPath(template.cwd) + (template.command ? ` · ${template.command}` : ''),
      // Com worktree falta a branch: o dialogo abre preenchido, pedindo so ela.
      run: () => void (template.worktree
        ? this.promptNewTerminal(template)
        : this.openTerminal({ name: template.name, cwd: template.cwd, command: template.command, color: template.color })),
    }));
  }

  /** O ▾ ao lado de "+ Terminal": so os templates. Sem nenhum, vai ao dialogo. */
  private async openTemplates(): Promise<void> {
    if (this.dialogOpen) return;
    if (this.templates.length === 0) {
      await this.promptNewTerminal();
      return;
    }
    this.dialogOpen = true;
    let chosen: PaletteItem | null = null;
    try {
      chosen = await openPalette(
        [...this.templateItems(), { label: 'Outro terminal…', hint: 'Ctrl+Shift+T', run: () => void this.promptNewTerminal() }],
        'Abrir um template…',
      );
    } finally {
      this.dialogOpen = false;
    }
    if (!chosen) {
      if (this.focusedId) this.panes.get(this.focusedId)?.focus();
      return;
    }
    chosen.run();
  }

  private async deleteTemplate(template: TerminalTemplate): Promise<void> {
    if (!await openConfirm({ title: `Apagar o template "${template.name}"?`, confirmLabel: 'Apagar', danger: true })) return;
    this.templates = await this.api.deleteTemplate(template.id);
  }

  private async openSettings(): Promise<void> {
    if (this.dialogOpen) return;
    this.dialogOpen = true;
    try {
      await openSettingsDialog(this.settings, (settings) => this.applySettings(settings), {
        canUpdate: this.canUpdate,
        usage: this.usageView.element,
        pickPhoto: () => this.pickPhoto(),
      });
    } finally {
      this.dialogOpen = false;
      if (this.focusedId) this.panes.get(this.focusedId)?.focus();
    }
  }

  private applySettings(settings: Settings): void {
    this.settings = settings;
    applyDocumentSettings(settings);
    void this.showPhoto();
    if (this.agentsPanel.open !== settings.agentsPanel) {
      this.agentsPanel.setOpen(settings.agentsPanel);
      this.toolbar.setAgentsPanel(settings.agentsPanel);
      // A area dos paineis mudou de largura: as linhas de vinculo se reposicionam.
      this.links.kick();
    }
    if (this.sidebar.open !== settings.sidebar) {
      this.sidebar.setOpen(settings.sidebar);
      this.toolbar.setSidebar(settings.sidebar);
      this.links.kick();
    }
    // Cabecalhos mudam de altura com a escala; o ResizeObserver de cada terminal refaz o fit.
    for (const pane of this.panes.values()) pane.setAppearance(settings);
    this.links.setEnabled(settings.showLinks);
    this.api.setSettings(settings);
  }

  private async createNote(): Promise<void> {
    const note = await this.api.createNote();
    this.addNote(note);
    this.showNew(note.id);
  }

  private async createTaskList(): Promise<void> {
    const list = await this.api.createTaskList();
    this.addTaskList(list);
    this.showNew(list.id);
  }

  private addDoc(doc: Doc): void {
    this.addPane(new DocPane(doc, this.api, this.paneCallbacks(), this.settings));
  }

  /** Abre um `.md` e vai ate ele; `fromId` = terminal ou documento de onde veio o caminho. */
  private async openDoc(path: string, fromId: string | null): Promise<void> {
    let doc: Doc;
    try {
      doc = await this.api.openDoc(path, fromId);
    } catch (error) {
      await openAlert('Nao foi possivel abrir o documento', ipcErrorMessage(error));
      return;
    }
    if (this.panes.has(doc.id)) return this.goTo(doc.id);
    this.addDoc(doc);
    this.placeAfter(doc.id, fromId);
    this.showNew(doc.id);
  }

  /** O agente criou um `.md`: entra numa aba ao lado do terminal dele, sem tirar voce de onde esta. */
  private async showWrittenDoc(terminalId: string, path: string): Promise<void> {
    const doc = await this.api.openDoc(path, terminalId).catch(() => null);
    if (!doc || this.panes.has(doc.id)) return;
    this.addDoc(doc);
    this.placeAfter(doc.id, terminalId);
    this.freshDocs.add(doc.id);
    this.saveTabs();
    if (doc.workspaceId === this.activeWorkspace) this.sync();
  }

  /** Poe a aba logo depois da de `anchorId` (e do par dela, se dividida). */
  private placeAfter(id: string, anchorId: string | null): void {
    const pair = anchorId ? splitOf(this.splits, anchorId)?.[1] ?? anchorId : null;
    const at = pair ? this.order.indexOf(pair) : -1;
    const next = at < 0 ? undefined : this.order[at + 1];
    if (next && next !== id) this.order = [...moveTab(this.arrangement, id, next).order];
  }

  /** Lista os `.md` do projeto do painel em foco. */
  private async pickDoc(fromId: string | null): Promise<void> {
    if (this.dialogOpen) return;
    this.dialogOpen = true;
    let chosen: PaletteItem | null = null;
    let empty: string | null = null;
    try {
      const { root, files } = await this.api.listDocs(fromId);
      if (files.length === 0) empty = root;
      else {
        const now = Date.now();
        chosen = await openPalette(files.map((file) => ({
          label: file.relative,
          detail: formatAge(now - file.modifiedAt),
          run: () => void this.openDoc(file.path, fromId),
        })), `Abrir qual documento de ${shortenPath(root)}?`);
      }
    } finally {
      this.dialogOpen = false;
    }
    if (empty) await openAlert('Nenhum documento encontrado', `Nao ha arquivos .md em ${empty}.`);
    if (chosen) chosen.run();
    else if (this.focusedId) this.panes.get(this.focusedId)?.focus();
  }

  /** Escolhe a foto de fundo; `null` se cancelou ou nao deu. */
  private async pickPhoto(): Promise<string | null> {
    try {
      const photo = await this.api.pickPhoto();
      if (!photo) return null;
      this.photo.element.src = photo.url;
      this.photo.file = photo.file;
      return photo.file;
    } catch (error) {
      await openAlert('Nao foi possivel usar esta imagem', ipcErrorMessage(error));
      return null;
    }
  }

  private async showPhoto(): Promise<void> {
    const { file } = this.settings.photo;
    const { element } = this.photo;
    element.hidden = file === null;
    if (!file || file === this.photo.file) return;
    this.photo.file = file;
    const url = await this.api.photoUrl(file);
    if (this.photo.file !== file) return;
    // A copia sumiu do disco: volta a ficar sem foto, com os paineis opacos.
    if (url) element.src = url;
    else this.applySettings({ ...this.settings, photo: { ...this.settings.photo, file: null } });
  }

  /** Exibe um painel recem-criado e da foco a ele. */
  private showNew(id: string): void {
    // Nasceu fora do workspace em uso (nao deveria): vai ate ele em vez de sumir.
    const pane = this.panes.get(id);
    if (pane && pane.workspaceId !== this.activeWorkspace) {
      void this.switchWorkspace(pane.workspaceId, id);
      return;
    }
    // Cresce a grade automaticamente ate caber, sem passar do escolhido.
    const needed = layoutFor(this.visibleIds().length);
    if (this.layout !== TABS_LAYOUT && isGridLayout(this.layout) && capacity(needed) > capacity(this.layout)) this.setLayout(needed);
    this.saveTabs();
    this.sync();
    this.board.revealPane(id);
    this.focus(id);
  }

  /** Nota ou lista com conteudo pede confirmacao: fechar apaga de vez. */
  private async closePane(id: string): Promise<void> {
    const pane = this.panes.get(id);
    if (pane instanceof NotePane) {
      if (!pane.isEmpty && !await openConfirm({
        title: 'Fechar esta nota?',
        message: 'Fechar apaga o conteudo dela.',
        confirmLabel: 'Fechar e apagar',
        danger: true,
      })) return;
      await this.api.deleteNote(id);
      this.removePane(id);
      return;
    }
    if (pane instanceof TaskPane) {
      if (!pane.isEmpty && !await openConfirm({
        title: 'Fechar esta lista?',
        message: 'Fechar apaga todas as tarefas dela.',
        confirmLabel: 'Fechar e apagar',
        danger: true,
      })) return;
      await this.api.deleteTaskList(id);
      this.removePane(id);
      return;
    }
    if (pane instanceof DocPane) {
      await this.api.closeDoc(id);
      this.removePane(id);
      return;
    }
    // Fechar mata o que estiver rodando: com um programa aberto, pergunta antes.
    const busy = pane instanceof TerminalPane ? await this.api.busyProgram(id) : null;
    if (busy && pane instanceof TerminalPane && !await openConfirm({
      title: `Fechar "${pane.name}"?`,
      message: `${busy} ainda esta rodando neste terminal e sera encerrado.`,
      confirmLabel: 'Fechar',
      danger: true,
    })) return;
    const worktree = pane instanceof TerminalPane ? pane.info.worktree : null;
    await this.api.closeTerminal(id);
    if (worktree) await this.offerWorktreeRemoval(worktree);
  }

  /**
   * Fechou um terminal num worktree: pergunta se apaga a pasta. A branch
   * sempre fica. Outro terminal ainda no mesmo worktree: nem pergunta.
   */
  private async offerWorktreeRemoval(worktree: WorktreeInfo): Promise<void> {
    if (this.terminalPanes(true).some((pane) => pane.info.worktree?.path === worktree.path)) return;
    let dirty: boolean;
    try {
      dirty = await this.api.worktreeDirty(worktree);
    } catch {
      return; // pasta ja removida por fora
    }
    const where = `${worktree.branch} (${shortenPath(worktree.path)})`;
    const remove = await openConfirm(dirty
      ? {
        title: 'Remover o worktree com mudancas nao commitadas?',
        message: `${where} tem mudancas NAO commitadas, que serao perdidas.\nA branch continua no repositorio.`,
        confirmLabel: 'Remover e perder as mudancas',
        danger: true,
      }
      : {
        title: 'Remover tambem o worktree?',
        message: `${where}: a pasta e apagada; a branch continua no repositorio.`,
        confirmLabel: 'Remover',
      });
    if (!remove) return;
    try {
      await this.api.removeWorktree(worktree, dirty);
    } catch (error) {
      await openAlert('Nao foi possivel remover o worktree', ipcErrorMessage(error));
    }
  }

  /**
   * Um terminal em foco, com a janela ativa, ja esta sendo visto — nesse caso
   * o pedido de atencao se resolve sozinho.
   */
  private trackAttention(snapshot: TerminalSnapshot): void {
    // Update de um terminal que ja saiu da tela nao pode ressuscitar o contador.
    if (!this.panes.has(snapshot.id)) {
      this.attention.delete(snapshot.id);
      this.toolbar.setAttention(this.attention.size);
      this.updatePaging();
      return;
    }
    if (snapshot.needsAttention && snapshot.id === this.focusedId && document.hasFocus()) {
      this.acknowledge(snapshot.id);
      return;
    }
    if (snapshot.needsAttention) this.attention.add(snapshot.id);
    else this.attention.delete(snapshot.id);
    this.toolbar.setAttention(this.attention.size);
    this.updatePaging();
    this.refreshWorkspaceUi();
  }

  private acknowledge(id: string): void {
    if (!(this.panes.get(id) instanceof TerminalPane)) return;
    // Sempre avisa o main: o contador da UI e o estado da sessao podem estar
    // dessincronizados, e do lado de la o acknowledge e no-op quando nao ha nada.
    this.api.acknowledgeTerminal(id);
    if (this.attention.delete(id)) {
      this.toolbar.setAttention(this.attention.size);
      this.updatePaging();
      this.refreshWorkspaceUi();
    }
  }

  private goToNextAttention(): void {
    // Percorre na ordem das abas, comecando depois do terminal em foco.
    const start = this.focusedId ? this.order.indexOf(this.focusedId) + 1 : 0;
    for (let i = 0; i < this.order.length; i += 1) {
      const id = this.order[(start + i) % this.order.length]!;
      if (!this.attention.has(id)) continue;
      this.goTo(id);
      return;
    }
  }

  private addTerminal(snapshot: TerminalSnapshot, rect: CanvasRect | null = null): void {
    const pane = new TerminalPane(snapshot, this.api, this.paneCallbacks(), this.settings, rect);
    this.addPane(pane);
    this.applyUsage(pane);
    // A janela recarregada nao tem o status que o main ja mandou antes.
    if (snapshot.worktree) this.api.requestWorktreeStatus(snapshot.id);
  }

  /** O que o agente mudou no worktree do terminal. */
  private async showDiff(id: string): Promise<void> {
    const pane = this.panes.get(id);
    if (!(pane instanceof TerminalPane) || !pane.info.worktree || this.dialogOpen) return;
    this.dialogOpen = true;
    try {
      await openDiffDialog(`${pane.name} · ⎇ ${pane.info.worktree.branch}`, () => this.api.worktreeDiff(id), {
        branch: pane.info.worktree.branch,
        commit: (message) => this.api.worktreeCommit(id, message),
        merge: () => this.api.worktreeMerge(id),
        openPr: () => this.api.worktreeOpenPr(id),
        openUrl: (url) => this.api.openExternal(url),
      });
    } finally {
      this.dialogOpen = false;
    }
    this.api.requestWorktreeStatus(id);
  }

  private async openInEditor(id: string): Promise<void> {
    const error = await this.api.openInEditor(id);
    if (error) await openAlert('Abrir no editor', error);
  }

  private applyUsageSummary(summary: UsageSummary): void {
    this.usageView.render(summary);
    this.usageBySession = summary.bySession;
    for (const pane of this.terminalPanes(true)) this.applyUsage(pane);
    this.refreshOverviews();
  }

  private applyUsage(pane: TerminalPane): void {
    const session = pane.info.claudeSession;
    pane.setUsage((session && this.usageBySession[session]) || null);
  }

  private addNote(note: Note): void {
    this.addPane(new NotePane(note, this.api, this.paneCallbacks(), this.settings));
  }

  private addTaskList(list: TaskList): void {
    this.addPane(new TaskPane(list, this.api, this.paneCallbacks(), this.settings));
  }

  private paneCallbacks() {
    return {
      onFocus: (id: string) => this.focus(id),
      onClose: (id: string) => void this.closePane(id),
      onMaximize: (id: string) => {
        this.toggleMaximize(id);
        this.focus(id);
      },
      onSend: (sourceId: string, text: string, pick: boolean) => this.sendToTerminal(sourceId, text, pick),
      onLinkGesture: (sourceId: string, event: MouseEvent) => this.beginLinkGesture(sourceId, event),
      onLinkPick: (sourceId: string) => void this.pickLink(sourceId),
      onShowDiff: (id: string) => void this.showDiff(id),
      agentOf: (terminalId: string) => {
        const pane = this.panes.get(terminalId);
        return pane instanceof TerminalPane ? pane.info.agent : null;
      },
      onQueueChange: (listId: string, terminalId: string | null, hasNext: boolean) =>
        this.setQueue(listId, terminalId, hasNext),
      onRenamed: () => this.refreshOverviews(),
      onOpenEditor: (id: string) => void this.openInEditor(id),
      onDuplicate: (id: string) => void this.duplicateTerminal(id),
      onOpenDoc: (fromId: string, path: string) => void this.openDoc(path, fromId),
      onPickDoc: (fromId: string) => void this.pickDoc(fromId),
    };
  }

  private addPane(pane: Panel): void {
    this.panes.set(pane.id, pane);
    this.order.push(pane.id);
    this.refreshOverviews();
  }

  private removePane(id: string): void {
    const pane = this.panes.get(id);
    if (!pane) return;
    // Fechar o painel em foco passa o foco ao vizinho (o seguinte, ou o anterior se era o ultimo).
    let neighbor: string | undefined;
    if (this.focusedId === id) {
      const ids = this.visibleIds();
      const index = ids.indexOf(id);
      if (index >= 0) neighbor = ids[index + 1] ?? ids[index - 1];
    }
    this.panes.delete(id);
    this.freshDocs.delete(id);
    this.attention.delete(id);
    this.toolbar.setAttention(this.attention.size);
    this.updatePaging();
    const position = this.order.indexOf(id);
    // splice(-1, 1) removeria o ultimo item; so mexe se o id realmente estiver la.
    if (position >= 0) this.order.splice(position, 1);
    pane.dispose();
    this.dropSplit(id);
    if (this.focusedId === id) this.focusedId = null;
    this.refreshOverviews();
    // Terminal fechado de vez: quem estava vinculado a ele fica sem vinculo.
    if (pane instanceof TerminalPane) {
      for (const source of this.linkSources()) if (source.terminalId === id) source.setLink(null);
      this.refreshLinks();
    }
    this.sync();
    if (neighbor) this.goTo(neighbor);
  }

  private toggleMaximize(id: string): void {
    this.board.toggleMaximize(id);
    // Maximizar pelo teclado nao passa por clique: a camada de vinculos precisa saber.
    this.links.kick();
  }

  /** Troca de pagina na grade; o foco nao fica num painel que saiu da tela. */
  private changePage(delta: number): void {
    this.board.setPage(this.board.currentPage + delta);
    const visible = this.board.visiblePanes();
    if (visible.length > 0 && !visible.some((pane) => pane.id === this.focusedId)) this.focus(visible[0]!.id);
  }

  /** Muda o layout por acao do usuario: reflete na UI e persiste. */
  private setLayout(layout: LayoutId): void {
    this.applyLayout(layout);
    this.api.setLayout(layout);
  }

  private applyLayout(layout: LayoutId): void {
    const previous = this.board;
    this.layout = layout;
    if (isGridLayout(layout)) this.grid.setLayout(layout);
    // Trocar entre grade e area livre: quem sai solta os paineis antes.
    if (previous !== this.board) previous.setPanes([]);
    this.toolbar.setLayout(layout);
    this.sync();
    if (this.focusedId) this.board.revealPane(this.focusedId);
  }

  private focus(id: string): void {
    if (this.freshDocs.delete(id)) this.refreshOverviews();
    if (this.focusedId === id) {
      this.panes.get(id)?.focus();
      this.acknowledge(id);
      return;
    }
    this.focusedId = id;
    const workspaceId = this.panes.get(id)?.workspaceId;
    if (workspaceId) this.lastFocused.set(workspaceId, id);
    this.refreshOverviews();
    // Focar pode trazer o painel para a frente ou mover a vista ate ele.
    this.links.kick();
    for (const [paneId, pane] of this.panes) pane.setFocused(paneId === id);
    this.panes.get(id)?.focus();
    this.acknowledge(id);
  }

  private rememberDir(dir: string): void {
    this.recentDirs = [dir, ...this.recentDirs.filter((d) => d !== dir)].slice(0, 12);
    this.defaultDir = dir;
  }

  private updatePaging(): void {
    this.refreshOverviews();
    const page = this.board.currentPage;
    const waiting = new Set<number>();
    if (this.board === this.grid) {
      for (const id of this.attention) {
        const at = this.grid.pageOf(id);
        if (at >= 0 && at !== page) waiting.add(at);
      }
    }
    this.toolbar.setPaging(page, this.board.pageCount, [...waiting].sort((a, b) => a - b));
  }

  private sync(): void {
    const visible = this.visibleIds();
    const hasPanes = visible.length > 0;
    this.emptyState.hidden = hasPanes;
    // A area livre fica visivel mesmo vazia: o fundo e onde se trabalha.
    this.grid.element.hidden = !hasPanes || this.board !== this.grid;
    this.canvas.element.hidden = this.board !== this.canvas;
    const panes = visible.map((id) => this.panes.get(id)!);
    if (this.board === this.grid) this.grid.setPanes(panes, this.splits);
    else this.board.setPanes(panes);
    // Paineis entraram, sairam ou mudaram de lugar (a vista pode ainda assentar).
    this.links.kick();
    visible.forEach((id, index) => {
      const header = this.panes.get(id)?.header;
      if (!header) return;
      if (index < 9) header.dataset.index = String(index + 1);
      else delete header.dataset.index;
    });
    this.updatePaging();
  }
}

function splitSide(pair: Split | null, id: string): 'left' | 'right' | null {
  if (!pair) return null;
  return pair[0] === id ? 'left' : 'right';
}

const LAYOUT_NAMES: Array<{ id: LayoutId; name: string }> = [
  { id: '1', name: 'abas' },
  { id: '2', name: '2 lado a lado' },
  { id: '3', name: '3 paineis' },
  { id: '4', name: 'grade 2x2' },
  { id: '6', name: 'grade 3x2' },
  { id: '8', name: 'grade 4x2' },
  { id: 'free', name: 'area livre' },
];

function paneGlyph(pane: Panel): string {
  if (pane instanceof DocPane) return '¶';
  return pane instanceof NotePane ? '✎' : '☑';
}

function paneLabel(pane: Panel): string {
  const named = pane instanceof TerminalPane || pane instanceof NotePane || pane instanceof TaskPane || pane instanceof DocPane;
  return (named && pane.name) || 'painel';
}

/** O Electron embrulha o erro do main: "Error invoking remote method 'x': Error: <mensagem>". */
function ipcErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
}

const SHORTCUTS_HELP = [
  'Ctrl+Shift+T — novo terminal (Ctrl+T fora de um terminal)',
  'Ctrl+Shift+N — nova nota',
  'Ctrl+Shift+L — nova lista de tarefas',
  'Ctrl+Shift+E — abrir um documento (.md) do projeto',
  'Ctrl+Shift+P — todos os comandos',
  'Ctrl+Shift+O — workspaces',
  'Ctrl+Shift+B — barra lateral de workspaces e terminais',
  'Ctrl+Shift+A — proximo terminal aguardando',
  'Ctrl+Shift+M — maximizar / restaurar painel',
  'Ctrl+Shift+D — dividir a aba com outro painel / desfazer',
  'Ctrl+Shift+W — fechar painel',
  'F2 — renomear painel',
  'Alt+1..9 — ir para o painel N',
  'Ctrl+Tab / Ctrl+Shift+Tab — aba (painel) seguinte / anterior',
  'Ctrl+PgUp / PgDn — painel anterior / seguinte',
  'Ctrl+, — configuracoes',
  '',
  'No terminal:',
  'Ctrl+Shift+C / V — copiar / colar',
  'Ctrl+Shift+F — buscar no scrollback',
  'Ctrl+Shift+G — painel de agentes',
  'Ctrl+Shift+↑ / ↓ — prompt anterior / seguinte (shell com marcas OSC 133)',
  'Botao direito — menu do terminal',
  'Clique num caminho .md — abrir o documento ao lado',
  '',
  'Na lista de tarefas:',
  '↑ / ↓ — percorrer · Espaco — concluir · Enter — editar',
  'Delete — apagar · Alt+↑ / ↓ — mover',
  '',
  'Area livre: arraste o fundo para mover, Ctrl+roda para zoom.',
].join('\n');

function paneDetail(pane: Panel): string {
  if (pane instanceof TerminalPane) {
    const { notice } = pane.info;
    if (notice) return `🔔 ${notice}`;
    const usage = pane.usageText;
    const state = stateLabel(pane.info);
    return `terminal · ${state} · ${terminalPlace(pane.info)}${usage ? ` · ${usage}` : ''}`;
  }
  if (pane instanceof NotePane) return 'nota';
  if (pane instanceof TaskPane) return 'tarefas';
  if (pane instanceof DocPane) return `documento · ${shortenPath(pane.path)}`;
  return '';
}
