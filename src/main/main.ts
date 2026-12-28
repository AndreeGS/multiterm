import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  powerMonitor,
  screen,
  session,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { WorktreeService } from '../application/git/worktree-service.js';
import { WorktreeStatusService } from '../application/git/worktree-status-service.js';
import { resolveCwd, TerminalService } from '../application/terminal/terminal-service.js';
import { NotesService } from '../application/notes/notes-service.js';
import { TextsService } from '../application/canvas/texts-service.js';
import { FramesService } from '../application/canvas/frames-service.js';
import { TasksService } from '../application/tasks/tasks-service.js';
import { SubagentService } from '../application/terminal/subagent-service.js';
import { ClaudeSubagentReader } from '../infrastructure/usage/claude-subagent-reader.js';
import { UsageService } from '../application/usage/usage-service.js';
import { WorkspaceService } from '../application/workspace/workspace-service.js';
import { cleanCommitMessage, parseWorktreeInfo, type WorktreeInfo } from '../domain/git/worktree.js';
import type { NotePatch } from '../domain/notes/note.js';
import type { CanvasTextPatch } from '../domain/canvas/text.js';
import type { CanvasFramePatch } from '../domain/canvas/frame.js';
import type { TaskListPatch } from '../domain/tasks/task-list.js';
import { isPermissionAnswer } from '../domain/terminal/agent.js';
import { isClaudeCommand, withContinue } from '../domain/terminal/command.js';
import { parseTerminalSize, parseTerminalSpec } from '../domain/terminal/spec.js';
import type { TerminalSpec } from '../domain/terminal/types.js';
import { isSafeExternalUrl } from '../domain/url.js';
import type { SavedTerminal } from '../domain/workspace/config.js';
import {
  isGridLayout,
  isLayout,
  parseCanvasRect,
  parseCanvasView,
  parseTrackSizes,
  type CanvasRect,
} from '../domain/workspace/layout.js';
import { parsePaneColor } from '../domain/workspace/colors.js';
import { parsePaneTabs } from '../domain/workspace/pane-tabs.js';
import { visibleBounds } from '../domain/workspace/config.js';
import { editorArgv, parseSettings, type Settings } from '../domain/workspace/settings.js';
import { buildPalette } from '../domain/workspace/palette.js';
import { isPhotoFile, PHOTO_EXTENSIONS } from '../domain/workspace/photo.js';
import { PhotoStore } from '../infrastructure/persistence/photo-store.js';
import { JsonDocsStore } from '../infrastructure/persistence/json-docs-store.js';
import { isInside, listMarkdown, projectRoot, readDocImage, readMarkdown, resolveMarkdown } from '../infrastructure/docs/markdown-files.js';
import { DocsService } from '../application/docs/docs-service.js';
import type { DocPatch } from '../domain/docs/doc.js';
import { parseTemplate } from '../domain/workspace/template.js';
import { summarize } from '../domain/workspace/workspace.js';
import { setSaveFailureListener, takeRecoveredFiles } from '../infrastructure/persistence/atomic-json.js';
import { JsonConfigStore } from '../infrastructure/persistence/json-config-store.js';
import { JsonNotesStore } from '../infrastructure/persistence/json-notes-store.js';
import { JsonTextsStore } from '../infrastructure/persistence/json-texts-store.js';
import { JsonFramesStore } from '../infrastructure/persistence/json-frames-store.js';
import { JsonTasksStore } from '../infrastructure/persistence/json-tasks-store.js';
import { ScrollbackStore } from '../infrastructure/persistence/scrollback-store.js';
import { GitCli } from '../infrastructure/git/git-cli.js';
import { GhCli } from '../infrastructure/git/gh-cli.js';
import { startClaudeHooks, type ClaudeHooks } from '../infrastructure/agent/claude-hooks.js';
import { NodePtyFactory } from '../infrastructure/terminal/node-pty-adapter.js';
import { hasClaudeTranscript, hasProjectConversations } from '../infrastructure/usage/claude-paths.js';
import { CHANNELS, type BootstrapState, type RestoredSession } from '../shared/contract.js';
import { AttentionNotifier } from './attention.js';
import { Updater } from './updater.js';
import { FlowControl } from './flow-control.js';
import { OutputBatcher } from './output-batcher.js';

let mainWindow: BrowserWindow | null = null;
let workspace: WorkspaceService;
let terminals: TerminalService;
let attention: AttentionNotifier;
let usage: UsageService;
let subagents: SubagentService;
let notes: NotesService;
let texts: TextsService;
let frames: FramesService;
let tasks: TasksService;
let docs: DocsService;
let photos: PhotoStore;
let hooks: ClaudeHooks | null = null;
const updater = new Updater(
  () => workspace.current().settings.checkUpdates,
  (version) => send(CHANNELS.updateReady, version),
);
let scrollback: ScrollbackStore;
/**
 * Terminais restaurados cujo historico salvo ainda nao foi pedido pelo
 * renderer. Entregue uma vez: depois o buffer vivo ja o contem.
 */
const historyToRestore = new Set<string>();
/** Historico serializado mandado pelo renderer, no maximo (em caracteres). */
const MAX_HISTORY_CHARS = 4 * 1024 * 1024;
/** De quanto em quanto tempo o programa em foreground de cada terminal e conferido. */
const FOREGROUND_POLL_MS = 1500;
let foregroundTimer: NodeJS.Timeout | null = null;
const worktrees = new WorktreeService(new GitCli(), new GhCli());
const worktreeStatus = new WorktreeStatusService(worktrees, (id, status) => send(CHANNELS.worktreeStatus, id, status));
const flow = new FlowControl();
const output = new OutputBatcher((batch) => {
  send(CHANNELS.data, batch);
  for (const [id, data] of batch) {
    if (flow.sent(id, data.length)) pauseOutput(id);
  }
});
/** Pausas sem confirmacao do renderer por mais que isto sao desfeitas (nunca trava um terminal). */
const FLOW_STALL_MS = 5000;
const stallTimers = new Map<string, NodeJS.Timeout>();

function pauseOutput(id: string): void {
  terminals.pause(id);
  clearTimeout(stallTimers.get(id));
  stallTimers.set(id, setTimeout(() => {
    flow.forget(id);
    resumeOutput(id);
  }, FLOW_STALL_MS));
}

function resumeOutput(id: string): void {
  clearTimeout(stallTimers.get(id));
  stallTimers.delete(id);
  terminals.resume(id);
}
/** Posicao de cada terminal na area livre. Vive aqui porque a sessao nao sabe de layout. */
const terminalRects = new Map<string, CanvasRect>();
/**
 * Terminais da sessao anterior que o usuario ainda nao restaurou nem
 * descartou. Continuam no config, para nao se perderem se o app fechar antes.
 */
let pendingSession: SavedTerminal[] = [];
/** Durante a restauracao a lista muda aos poucos: grava so no final. */
let restoring = false;

function send(channel: string, ...args: unknown[]): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, ...args);
  }
}

/** Cor da janela antes do renderer pintar (evita um flash escuro no tema claro). */
function windowBackground({ theme, colors }: Settings): string {
  return buildPalette(theme, colors).colors.background;
}

function createWindow(): void {
  const { settings } = workspace.current();
  const window = visibleBounds(workspace.current().window, screen.getAllDisplays().map((display) => display.workArea));

  mainWindow = new BrowserWindow({
    x: window.x,
    y: window.y,
    width: window.width,
    height: window.height,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: windowBackground(settings),
    title: 'MultiTerm',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Sem o menu padrao do Electron (File/Edit/View/Window): nada nele e do app,
  // e os atalhos que importam o proprio app trata. No macOS o menu e do
  // sistema, fora da janela, e isto nao tem efeito.
  mainWindow.removeMenu();
  mainWindow.once('ready-to-show', () => {
    if (window.maximized) mainWindow?.maximize();
    mainWindow?.show();
  });
  mainWindow.on('close', (event) => {
    persistBounds();
    confirmQuit(event, () => mainWindow?.close());
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Links externos abrem no navegador, nunca dentro do app — e so http(s)/mailto.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  // A janela nunca sai do renderer: um arquivo ou URL arrastado para ela
  // carregaria outra pagina com acesso ao preload (e a criar terminais).
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.on('will-redirect', (event) => event.preventDefault());
  // Renderer caiu (GPU, memoria): as sessoes seguem vivas no main e o replay
  // reconstroi as telas. Limite para nao entrar em loop se ele cair ao subir.
  const crashes: number[] = [];
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    console.error('[main] renderer caiu:', details.reason);
    const now = Date.now();
    crashes.push(now);
    while (crashes.length > 0 && now - crashes[0]! > RELOAD_WINDOW_MS) crashes.shift();
    if (crashes.length <= MAX_RELOADS) mainWindow?.reload();
    else void offerReload(crashes);
  });

  void mainWindow.loadFile(RENDERER_PAGE);
  if (process.argv.includes('--dev')) mainWindow.webContents.openDevTools({ mode: 'detach' });
}

/**
 * Passou do limite de recarregamentos: em vez de uma janela em branco (com os
 * terminais rodando sem ninguem ver), o usuario decide.
 */
async function offerReload(crashes: number[]): Promise<void> {
  if (!mainWindow) return;
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'error',
    buttons: ['Recarregar', 'Sair'],
    defaultId: 0,
    cancelId: 0,
    title: 'MultiTerm',
    message: 'A interface do MultiTerm caiu varias vezes seguidas.',
    detail: 'Os terminais continuam rodando. Recarregar tenta abrir a interface de novo; sair encerra todos eles.',
  });
  if (response === 0) {
    crashes.length = 0;
    mainWindow?.reload();
    return;
  }
  quitConfirmed = true;
  app.quit();
}

/** Recarregamentos automaticos permitidos por janela de tempo, se o renderer cair. */
const MAX_RELOADS = 3;
const RELOAD_WINDOW_MS = 60_000;

/** Pagina do renderer: o unico remetente aceito no IPC. */
const RENDERER_PAGE = join(__dirname, '../renderer/index.html');
const RENDERER_URL = pathToFileURL(RENDERER_PAGE).href;

function isTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const url = event.senderFrame?.url;
  return typeof url === 'string' && url.split(/[?#]/)[0] === RENDERER_URL;
}

/** `ipcMain.handle` que recusa chamadas de qualquer frame que nao seja o renderer. */
function handle(channel: string, listener: (event: IpcMainInvokeEvent, ...args: any[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!isTrustedSender(event)) throw new Error('Remetente nao autorizado.');
    return listener(event, ...args);
  });
}

/** `ipcMain.on` que ignora mensagens de qualquer frame que nao seja o renderer. */
function on(channel: string, listener: (event: IpcMainEvent, ...args: any[]) => void): void {
  ipcMain.on(channel, (event, ...args: unknown[]) => {
    if (isTrustedSender(event)) listener(event, ...args);
  });
}

/** Permissoes que o renderer usa (copiar/colar no terminal e notas); o resto e negado. */
const ALLOWED_PERMISSIONS = new Set(['clipboard-read', 'clipboard-sanitized-write', 'notifications']);

function persistBounds(): void {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized()) return;
  const { x, y, width, height } = mainWindow.getNormalBounds();
  workspace.setWindowBounds({ x, y, width, height, ...(mainWindow.isMaximized() ? { maximized: true } : {}) });
}

/** Espelha os terminais abertos no config, para reabri-los na proxima vez. */
function persistTerminals(): void {
  if (restoring) return;
  const live = terminals.list().map((snapshot) => ({
    id: snapshot.id,
    name: snapshot.name,
    cwd: snapshot.cwd,
    shell: snapshot.shell,
    ...(snapshot.command ? { command: snapshot.command } : {}),
    ...(snapshot.color ? { color: snapshot.color } : {}),
    ...(snapshot.claudeSession ? { claudeSession: snapshot.claudeSession } : {}),
    ...(snapshot.worktree ? { worktree: snapshot.worktree } : {}),
    workspaceId: snapshot.workspaceId,
    rect: terminalRects.get(snapshot.id) ?? null,
  }));
  const next = [...live, ...pendingSession];
  // Mudancas de status (executando/ocioso, varias por segundo) chegam aqui
  // tambem, mas nao mudam nada do que e salvo: nao reescreve o config por elas.
  const signature = JSON.stringify(next);
  if (signature === persistedTerminals) return;
  persistedTerminals = signature;
  workspace.setTerminals(next);
}
let persistedTerminals = '';

function restoreSession(): RestoredSession {
  const saved = pendingSession;
  const restored: RestoredSession = { terminals: [], terminalRects: {} };
  restoring = true;
  try {
    pendingSession = [];
    for (const entry of saved) {
      const snapshot = terminals.create({
        name: entry.name,
        cwd: entry.cwd,
        shell: entry.shell,
        // Com a conversa salva, o proprio terminal a retoma (`--resume <id>`).
        command: entry.command && !entry.claudeSession ? resumeCommand(entry.command, entry.cwd) : entry.command,
        color: entry.color ?? null,
        claudeSession: entry.claudeSession ?? null,
        // Pasta removida por fora: o terminal abre no home, sem worktree.
        worktree: entry.worktree && existsSync(entry.worktree.path) ? entry.worktree : null,
        workspaceId: entry.workspaceId,
      }, undefined, entry.id);
      restored.terminals.push(snapshot);
      // Mesmo id de antes: o historico salvo dele e deste terminal.
      if (snapshot.id === entry.id) historyToRestore.add(snapshot.id);
      if (entry.rect) {
        terminalRects.set(snapshot.id, entry.rect);
        restored.terminalRects[snapshot.id] = entry.rect;
      }
    }
  } finally {
    restoring = false;
  }
  persistTerminals();
  return restored;
}

/**
 * Terminal salvo antes de existir a conversa por terminal: um `claude` volta
 * para a ultima conversa do diretorio (`--continue`). So quando ha conversa
 * salva para o diretorio: sem ela o `--continue` falha.
 */
function resumeCommand(command: string, cwd: string): string {
  if (!isClaudeCommand(command)) return command;
  return hasProjectConversations(cwd) ? withContinue(command) : command;
}

function registerIpc(): void {
  handle(CHANNELS.bootstrap, (): BootstrapState => {
    // Renderer novo (ou recarregado): o que estava em voo nunca sera confirmado.
    for (const id of flow.reset()) resumeOutput(id);
    const config = workspace.current();
    const active = workspace.active();
    return {
      workspaces: config.workspaces.map(summarize),
      activeWorkspace: active.id,
      layout: active.layout,
      layoutSizes: active.layoutSizes,
      notes: notes.list(),
      taskLists: tasks.list(),
      docs: docs.list(),
      texts: texts.list(),
      frames: frames.list(),
      recentDirs: config.recentDirs,
      recentCommands: config.recentCommands,
      templates: config.templates,
      terminals: terminals.list(),
      terminalRects: Object.fromEntries(terminalRects),
      canvasView: active.canvasView,
      paneTabs: config.paneTabs,
      settings: config.settings,
      pendingSession,
      defaultDir: config.recentDirs[0] ?? homedir(),
      homeDir: homedir(),
      configPath: join(app.getPath('userData'), 'config.json'),
      recoveredFiles: takeRecoveredFiles(),
      pendingUpdate: updater.pending,
      canUpdate: Updater.supported(),
    };
  });

  handle(CHANNELS.sessionRestore, () => restoreSession());
  handle(CHANNELS.sessionDiscard, () => {
    for (const entry of pendingSession) if (entry.id) scrollback.remove(entry.id);
    pendingSession = [];
    persistTerminals();
  });
  on(CHANNELS.saveScrollback, (_event, id: unknown, text: unknown) => {
    // So de terminal aberto: um save atrasado nao recria o arquivo de um
    // fechado. Saindo do app, as sessoes ja foram encerradas quando a janela
    // manda o ultimo historico; ai vale (os fechados ja nao tem painel).
    if (typeof id !== 'string' || typeof text !== 'string' || text.length > MAX_HISTORY_CHARS) return;
    if (terminals.snapshot(id) || shutDown) scrollback.save(id, text);
  });
  handle(CHANNELS.takeScrollback, (_event, id: unknown) => {
    if (typeof id !== 'string' || !historyToRestore.delete(id)) return null;
    return scrollback.load(id);
  });

  handle(CHANNELS.pickDirectory, async (_event, startIn?: string) => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Diretorio do projeto',
      defaultPath: startIn || workspace.current().recentDirs[0] || homedir(),
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  handle(CHANNELS.create, async (_event, raw: unknown, worktreeBranch?: unknown) => {
    const spec = parseTerminalSpec(raw);
    if (!spec) throw new Error('Terminal invalido.');
    // Worktree e workspace do spec so podem vir daqui: o renderer pede o
    // worktree pela branch, e o terminal nasce no workspace em uso.
    let resolved: TerminalSpec = { ...spec, worktree: null };
    if (typeof worktreeBranch === 'string' && worktreeBranch.trim()) {
      // Resolvido como o terminal faria: um cwd vazio ou relativo nao pode
      // virar o diretorio de trabalho do proprio app.
      const worktree = await worktrees.create(resolveCwd(spec.cwd), worktreeBranch.trim());
      resolved = { ...resolved, cwd: worktree.path, worktree };
    }
    // Lido depois do git: trocar de workspace enquanto o worktree e criado
    // poe o terminal no workspace em que voce esta agora.
    resolved = { ...resolved, workspaceId: workspace.active().id };
    const snapshot = terminals.create(resolved);
    // O recente e o diretorio que voce escolheu, nao a pasta do worktree.
    workspace.rememberDir(snapshot.worktree ? snapshot.worktree.repo : snapshot.cwd);
    if (snapshot.command) workspace.rememberCommand(snapshot.command);
    persistTerminals();
    return snapshot;
  });

  handle(CHANNELS.close, (_event, id: string) => terminals.close(id));
  handle(CHANNELS.restart, (_event, id: string, raw?: unknown) => {
    const cwd = typeof raw === 'string' && raw ? raw : undefined;
    terminals.restart(id, cwd);
    // O diretorio em que ele abriu de fato (um inexistente cai no home).
    const restarted = cwd ? terminals.snapshot(id) : null;
    if (restarted) workspace.rememberDir(restarted.cwd);
  });
  handle(CHANNELS.rename, (_event, id: string, name: unknown) => {
    if (typeof name === 'string' && name.length <= 200) terminals.rename(id, name);
  });
  handle(CHANNELS.moveTerminal, (_event, id: string, workspaceId: unknown) => {
    if (typeof workspaceId === 'string' && workspace.has(workspaceId)) terminals.moveToWorkspace(id, workspaceId);
  });
  handle(CHANNELS.workspaceSwitch, (_event, id: string) => workspace.activate(id));
  handle(CHANNELS.workspaceCreate, (_event, name: unknown) =>
    workspace.createWorkspace(typeof name === 'string' ? name : ''));
  handle(CHANNELS.workspaceRename, (_event, id: string, name: unknown) => {
    if (typeof name === 'string') workspace.renameWorkspace(id, name);
    return workspace.current().workspaces.map(summarize);
  });
  on(CHANNELS.workspaceSetColor, (_event, id: unknown, raw: unknown) => {
    const color = parsePaneColor(raw);
    if (typeof id === 'string' && color) workspace.setWorkspaceColor(id, color);
  });
  on(CHANNELS.setPaneTabs, (_event, tabs: unknown) => {
    // Saindo do app os terminais fecham um a um: as divisoes nao se desfazem por isso.
    if (!shutDown) workspace.setPaneTabs(parsePaneTabs(tabs));
  });
  handle(CHANNELS.workspaceDelete, (_event, id: string) => {
    if (!workspace.removeWorkspace(id)) return null;
    for (const snapshot of terminals.list()) {
      if (snapshot.workspaceId === id) terminals.close(snapshot.id);
    }
    for (const entry of pendingSession) if (entry.workspaceId === id && entry.id) scrollback.remove(entry.id);
    pendingSession = pendingSession.filter((entry) => entry.workspaceId !== id);
    notes.removeWorkspace(id);
    tasks.removeWorkspace(id);
    docs.removeWorkspace(id);
    texts.removeWorkspace(id);
    frames.removeWorkspace(id);
    persistTerminals();
    return workspace.active();
  });
  handle(CHANNELS.setColor, (_event, id: string, color: unknown) => {
    terminals.setColor(id, parsePaneColor(color));
  });
  handle(CHANNELS.gitInfo, (_event, cwd: unknown) =>
    typeof cwd === 'string' && cwd ? worktrees.info(cwd) : { repo: null, branch: null });
  handle(CHANNELS.worktreeDirty, (_event, raw: unknown) => {
    const worktree = parseWorktreeInfo(raw);
    return worktree ? worktrees.isDirty(worktree) : false;
  });
  handle(CHANNELS.worktreeRemove, async (_event, raw: unknown, force: unknown) => {
    const worktree = parseWorktreeInfo(raw);
    if (!worktree) throw new Error('Worktree invalido.');
    await worktrees.remove(worktree, force === true);
  });
  on(CHANNELS.worktreeStatusRequest, (_event, id: unknown) => {
    if (typeof id === 'string') worktreeStatus.request(id);
  });
  // O worktree vem da sessao, pelo id: o renderer nao escolhe que pasta o git le.
  handle(CHANNELS.worktreeDiff, (_event, id: unknown) => {
    const worktree = typeof id === 'string' ? terminals.snapshot(id)?.worktree : null;
    if (!worktree) throw new Error('Este terminal nao tem worktree.');
    return worktrees.diff(worktree);
  });
  // Fechar o ciclo do worktree: sempre pelo id do terminal (o main acha o worktree).
  const worktreeOf = (id: unknown): WorktreeInfo => {
    const worktree = typeof id === 'string' ? terminals.snapshot(id)?.worktree : null;
    if (!worktree) throw new Error('Este terminal nao tem worktree.');
    return worktree;
  };
  handle(CHANNELS.worktreeCommit, async (_event, id: unknown, raw: unknown) => {
    const message = cleanCommitMessage(raw);
    if (!message) throw new Error('Escreva uma mensagem de commit.');
    await worktrees.commit(worktreeOf(id), message);
    worktreeStatus.request(id as string);
  });
  handle(CHANNELS.worktreeMerge, async (_event, id: unknown) => {
    const outcome = await worktrees.mergeIntoBase(worktreeOf(id));
    worktreeStatus.request(id as string);
    return outcome;
  });
  handle(CHANNELS.worktreeOpenPr, async (_event, id: unknown) => {
    const url = await worktrees.openPullRequest(worktreeOf(id));
    worktreeStatus.request(id as string);
    return url;
  });
  handle(CHANNELS.openInEditor, (_event, id: unknown) => {
    const doc = typeof id === 'string' ? docs.get(id) : null;
    if (doc) return openInEditor(doc.path, dirname(doc.path));
    const snapshot = typeof id === 'string' ? terminals.snapshot(id) : null;
    if (!snapshot) return 'Terminal nao encontrado.';
    return openInEditor(snapshot.worktree?.path ?? snapshot.cwd);
  });
  handle(CHANNELS.templateSave, (_event, input: unknown) => {
    const template = parseTemplate(input, randomUUID());
    if (template) workspace.saveTemplate(template);
    return workspace.current().templates;
  });
  handle(CHANNELS.templateDelete, (_event, id: string) => {
    workspace.removeTemplate(id);
    return workspace.current().templates;
  });
  on(CHANNELS.setRect, (_event, id: string, rect: unknown) => {
    // Pode chegar logo depois do terminal fechar: nao ressuscita a posicao dele.
    if (!terminals.snapshot(id)) return;
    const parsed = parseCanvasRect(rect);
    if (parsed) terminalRects.set(id, parsed);
    else terminalRects.delete(id);
    persistTerminals();
  });
  handle(CHANNELS.busyProgram, (_event, id: string) => terminals.busyProgram(id));
  on(CHANNELS.ackOutput, (_event, id: unknown, bytes: unknown) => {
    if (typeof id !== 'string' || !Number.isFinite(bytes)) return;
    if (flow.acked(id, bytes as number)) resumeOutput(id);
    else if (flow.isPaused(id)) pauseOutput(id); // ainda alcancando: renova o prazo
  });
  on(CHANNELS.openExternal, (_event, url: unknown) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
  });
  handle(CHANNELS.interrupt, (_event, id: string) => terminals.interrupt(id));
  // Resposta pelo cartao do app; so vale se o pedido ainda esta aberto naquele terminal.
  on(CHANNELS.answerPermission, (_event, id: unknown, askId: unknown, answer: unknown) => {
    if (typeof id !== 'string' || typeof askId !== 'string' || !isPermissionAnswer(answer)) return;
    if (terminals.answerPermission(id, askId, answer)) hooks?.answer(askId, answer);
  });
  on(CHANNELS.setQueued, (_event, id: unknown, queued: unknown) => {
    if (typeof id === 'string') terminals.setQueued(id, queued === true);
  });
  handle(CHANNELS.replay, (_event, id: string) => {
    // O que esta no lote entra no replay; entregar antes garante que nenhum
    // lote misture chunks de antes e de depois dele.
    output.flush();
    return terminals.replay(id);
  });

  on(CHANNELS.acknowledge, (_event, id: string) => terminals.acknowledge(id));
  on(CHANNELS.write, (_event, id: string, data: unknown) => {
    if (typeof data === 'string') terminals.write(id, data);
  });
  on(CHANNELS.resize, (_event, id: string, cols: unknown, rows: unknown) => {
    const size = parseTerminalSize(cols, rows);
    if (size) terminals.resize(id, size);
  });
  handle(CHANNELS.usageGet, () => usage.current());
  on(CHANNELS.usageRefresh, () => void usage.refresh());
  on(CHANNELS.installUpdate, () => updater.install());
  on(CHANNELS.setLayout, (_event, layout: unknown) => {
    if (isLayout(layout)) workspace.setLayout(layout);
  });
  on(CHANNELS.setLayoutSizes, (_event, layout: unknown, sizes: unknown) => {
    if (!isGridLayout(layout)) return;
    const parsed = parseTrackSizes(layout, sizes);
    if (parsed) workspace.setLayoutSizes(layout, parsed);
  });
  on(CHANNELS.setCanvasView, (_event, view: unknown) => {
    const parsed = parseCanvasView(view);
    if (parsed) workspace.setCanvasView(parsed);
  });
  on(CHANNELS.setSettings, (_event, settings: unknown) => {
    const parsed = parseSettings(settings);
    workspace.setSettings(parsed);
    mainWindow?.setBackgroundColor(windowBackground(parsed));
  });

  handle(CHANNELS.noteCreate, () => notes.create(workspace.active().id));
  on(CHANNELS.noteUpdate, (_event, id: string, patch: NotePatch) => {
    if (typeof patch === 'object' && patch !== null) notes.update(id, withKnownWorkspace(patch));
  });
  handle(CHANNELS.noteDelete, (_event, id: string) => notes.remove(id));

  // Terminal ou documento de onde veio o pedido: diz a pasta e o workspace.
  const origin = (id: unknown): { dir: string; workspaceId: string } => {
    const terminal = typeof id === 'string' ? terminals.snapshot(id) : null;
    if (terminal) return { dir: terminal.cwd, workspaceId: terminal.workspaceId };
    const doc = typeof id === 'string' ? docs.get(id) : null;
    if (doc) return { dir: dirname(doc.path), workspaceId: doc.workspaceId };
    return { dir: workspace.current().recentDirs[0] ?? homedir(), workspaceId: workspace.active().id };
  };
  handle(CHANNELS.docOpen, (_event, raw: unknown, fromId: unknown) => {
    const { dir, workspaceId } = origin(fromId);
    const path = typeof raw === 'string' ? resolveMarkdown(raw, dir) : null;
    if (!path) throw new Error(`Nao achei ${typeof raw === 'string' ? raw.slice(0, 300) : 'o arquivo'} a partir de ${dir}.`);
    return docs.open(path, workspaceId);
  });
  // O arquivo lido e sempre o de um documento aberto: o renderer so manda o id.
  handle(CHANNELS.docRead, (_event, id: unknown) => {
    const doc = typeof id === 'string' ? docs.get(id) : null;
    return doc ? readMarkdown(doc.path) : { error: 'Documento fechado.' };
  });
  handle(CHANNELS.docImage, (_event, id: unknown, src: unknown) => {
    const doc = typeof id === 'string' ? docs.get(id) : null;
    return doc && typeof src === 'string' ? readDocImage(doc.path, src) : null;
  });
  handle(CHANNELS.docList, async (_event, fromId: unknown) => {
    const root = projectRoot(origin(fromId).dir);
    return { root, files: await listMarkdown(root) };
  });
  on(CHANNELS.docUpdate, (_event, id: string, patch: DocPatch) => {
    if (typeof patch === 'object' && patch !== null) docs.update(id, withKnownWorkspace(patch));
  });
  handle(CHANNELS.docClose, (_event, id: string) => docs.remove(id));

  handle(CHANNELS.photoPick, async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Foto de fundo',
      defaultPath: app.getPath('pictures'),
      filters: [{ name: 'Imagens', extensions: [...PHOTO_EXTENSIONS, 'jpeg'] }],
      properties: ['openFile'],
    });
    const [path] = result.filePaths;
    return result.canceled || !path ? null : photos.import(path);
  });
  handle(CHANNELS.photoUrl, (_event, file: unknown) => (isPhotoFile(file) ? photos.url(file) : null));

  handle(CHANNELS.taskListCreate, () => tasks.create(workspace.active().id));
  on(CHANNELS.taskListUpdate, (_event, id: string, patch: TaskListPatch) => {
    if (typeof patch === 'object' && patch !== null) tasks.update(id, withKnownWorkspace(patch));
  });
  handle(CHANNELS.taskListDelete, (_event, id: string) => tasks.remove(id));

  handle(CHANNELS.textCreate, (_event, x: unknown, y: unknown) =>
    texts.create(Number.isFinite(x) ? (x as number) : 0, Number.isFinite(y) ? (y as number) : 0, workspace.active().id),
  );
  on(CHANNELS.textUpdate, (_event, id: string, patch: CanvasTextPatch) => {
    if (typeof patch === 'object' && patch !== null) texts.update(id, patch);
  });
  handle(CHANNELS.textDelete, (_event, id: string) => texts.remove(id));

  handle(CHANNELS.frameCreate, (_event, rect: unknown) => {
    const parsed = parseCanvasRect(rect);
    if (!parsed) throw new Error('Retangulo invalido.');
    return frames.create(parsed, workspace.active().id);
  });
  on(CHANNELS.frameUpdate, (_event, id: string, patch: CanvasFramePatch) => {
    if (typeof patch === 'object' && patch !== null) frames.update(id, patch);
  });
  handle(CHANNELS.frameDelete, (_event, id: string) => frames.remove(id));
}

let shutDown = false;
/** O usuario ja confirmou encerrar os programas rodando: nao pergunta de novo. */
let quitConfirmed = false;
let askingQuit = false;

/** "nome: programa" de cada terminal com algo rodando alem do shell. */
function busyPrograms(): string[] {
  return terminals.list().flatMap((snapshot) => {
    const program = terminals.busyProgram(snapshot.id);
    return program ? [`${snapshot.name || snapshot.cwd}: ${program}`] : [];
  });
}

/**
 * Fechar a janela ou sair encerra todos os terminais. Com algum programa
 * rodando (um agente no meio de uma tarefa), cancela o evento e pergunta;
 * `proceed` refaz o fechamento se o usuario confirmar.
 */
function confirmQuit(event: Electron.Event, proceed: () => void): boolean {
  if (quitConfirmed || shutDown || !terminals) return false;
  const busy = busyPrograms();
  if (busy.length === 0) return false;
  event.preventDefault();
  if (askingQuit) return true;
  askingQuit = true;
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    buttons: ['Sair mesmo assim', 'Cancelar'],
    defaultId: 1,
    cancelId: 1,
    title: 'MultiTerm',
    message: busy.length === 1
      ? 'Um terminal ainda esta rodando um programa.'
      : `${busy.length} terminais ainda estao rodando programas.`,
    detail: `${busy.join('\n')}\n\nSair encerra todos eles.`,
  };
  const answer = mainWindow ? dialog.showMessageBox(mainWindow, options) : dialog.showMessageBox(options);
  void answer.then(({ response }) => {
    askingQuit = false;
    if (response !== 0) return;
    quitConfirmed = true;
    proceed();
  });
  return true;
}

/** Grava tudo e encerra os terminais. Idempotente: varios caminhos levam aqui. */
/**
 * Abre `dir` no editor das configuracoes, como processo solto (sobrevive ao
 * app) e sem shell. Devolve a mensagem de erro, ou `null` se abriu.
 */
/** `target` = a pasta ou o arquivo a abrir; `dir` = onde o editor roda. */
function openInEditor(target: string, dir = target): Promise<string | null> {
  const command = workspace.current().settings.editorCommand;
  const argv = editorArgv(command, target);
  if (!argv) return Promise.resolve('Configure o editor em Configuracoes (Ctrl+,).');
  const [program, ...args] = argv;
  // Sem isto, a pasta apagada viraria um ENOENT confundido com "editor nao encontrado".
  if (!existsSync(target)) return Promise.resolve(`${target} nao existe mais.`);
  return new Promise((resolve) => {
    try {
      const child = spawn(program, args, { cwd: dir, detached: true, stdio: 'ignore' });
      child.once('spawn', () => {
        child.unref();
        resolve(null);
      });
      child.once('error', (error: NodeJS.ErrnoException) => {
        resolve(error.code === 'ENOENT'
          ? `"${program}" nao foi encontrado no PATH. Ajuste o editor em Configuracoes (Ctrl+,).`
          : `Nao foi possivel abrir "${program}": ${error.message}`);
      });
    } catch (error) {
      resolve(`Nao foi possivel abrir "${program}": ${(error as Error).message}`);
    }
  });
}

function shutdown(): void {
  if (shutDown) return;
  shutDown = true;
  persistBounds();
  usage?.stop();
  subagents?.stop();
  worktreeStatus.stop();
  updater.stop();
  if (foregroundTimer) clearInterval(foregroundTimer);
  hooks?.stop();
  docs?.stop();
  output.dispose();
  terminals?.closeAll();
  flushData();
}

/** Grava agora o que esta esperando o debounce. */
function flushData(): void {
  workspace?.flush();
  notes?.flush();
  texts?.flush();
  frames?.flush();
  tasks?.flush();
  docs?.flush();
}

/**
 * Itens de um workspace que nao existe mais (config resetado ou editado por
 * fora) vao para o workspace ativo, em vez de ficarem invisiveis.
 */
function adoptOrphans(): void {
  const validIds = new Set(workspace.current().workspaces.map((item) => item.id));
  const target = workspace.active().id;
  notes.adoptOrphans(validIds, target);
  tasks.adoptOrphans(validIds, target);
  docs.adoptOrphans(validIds, target);
  texts.adoptOrphans(validIds, target);
  frames.adoptOrphans(validIds, target);
  if (pendingSession.every((entry) => validIds.has(entry.workspaceId))) return;
  pendingSession = pendingSession.map((entry) => (validIds.has(entry.workspaceId) ? entry : { ...entry, workspaceId: target }));
  persistTerminals();
}

/** Uma gravacao falhou (disco cheio, permissao): avisa uma vez, o app segue tentando. */
function warnSaveFailure(file: string, error: unknown): void {
  if (shutDown) return;
  const options: Electron.MessageBoxOptions = {
    type: 'error',
    title: 'MultiTerm',
    message: `Nao foi possivel salvar ${basename(file)}.`,
    detail: `${file}\n${error instanceof Error ? error.message : String(error)}\n\n`
      + 'O app tenta de novo a cada alteracao e ao fechar. Ate la, as mudancas ficam so na memoria.',
  };
  void (mainWindow ? dialog.showMessageBox(mainWindow, options) : dialog.showMessageBox(options));
}

/** Mover para um workspace que nao existe deixaria o item invisivel para sempre. */
function withKnownWorkspace<T extends { workspaceId?: string }>(patch: T): T {
  if (patch.workspaceId === undefined || workspace.has(patch.workspaceId)) return patch;
  const { workspaceId: _ignored, ...rest } = patch;
  return rest as T;
}

// Dados sempre em ~/.config/multiterm (ou o equivalente do SO). Sem isto o
// caminho sai do nome do app, e o empacotado se chama "MultiTerm": no Linux
// seria outra pasta, e o app instalado abriria sem nada do que voce tinha.
app.setPath('userData', join(app.getPath('appData'), 'multiterm'));

// O AppImage e montado sem setuid, entao o sandbox de setuid do Chromium nunca
// funciona nele (e em varias distros o de user namespaces esta bloqueado). Sem
// isto ele aborta ao abrir — o mesmo que o bin/multiterm faz para o `npm start`.
// O renderer continua com `sandbox: true` e contextIsolation.
if (process.env.APPIMAGE) app.commandLine.appendSwitch('no-sandbox');

// Uma unica instancia: abrir de novo apenas foca a janela existente.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  void app.whenReady().then(() => {
    setSaveFailureListener(warnSaveFailure);
    workspace = new WorkspaceService(new JsonConfigStore(app.getPath('userData')));
    notes = new NotesService(new JsonNotesStore(app.getPath('userData')));
    texts = new TextsService(new JsonTextsStore(app.getPath('userData')));
    frames = new FramesService(new JsonFramesStore(app.getPath('userData')));
    tasks = new TasksService(new JsonTasksStore(app.getPath('userData')));
    docs = new DocsService(new JsonDocsStore(app.getPath('userData')), (id) => send(CHANNELS.docChanged, id));
    photos = new PhotoStore(app.getPath('userData'));
    // Trocar de foto deixa a anterior no disco ate aqui: "cancelar" nao existe nas configuracoes.
    photos.prune(workspace.current().settings.photo.file);
    attention = new AttentionNotifier(() => mainWindow, (id) => send(CHANNELS.focusTerminal, id));
    // Antes dos terminais: cada um nasce sabendo onde mandar os hooks do Claude.
    hooks = startClaudeHooks(app.getPath('userData'), process.execPath, {
      onEvent: (token, event) => terminals.agentEvent(token, event),
      onAskGone: (askId) => terminals.permissionGone(askId),
    });
    terminals = new TerminalService(new NodePtyFactory(), {
      onData: (id, chunk, seq) => output.push(id, chunk, seq),
      onUpdate: (snapshot) => {
        attention.observe(snapshot);
        worktreeStatus.observe(snapshot);
        send(CHANNELS.update, snapshot);
        // Renomear e reiniciar em outro diretorio chegam por aqui.
        persistTerminals();
      },
      onClose: (id) => {
        // Fechar e de vez: o historico vai junto (sair do app nao passa por aqui).
        scrollback.remove(id);
        historyToRestore.delete(id);
        // O ultimo lote sai antes de esquecer o controle de fluxo: entregar
        // depois recriaria a contagem (e ate uma pausa) de um terminal morto.
        output.flush();
        attention.forget(id);
        worktreeStatus.forget(id);
        terminalRects.delete(id);
        flow.forget(id);
        clearTimeout(stallTimers.get(id));
        stallTimers.delete(id);
        persistTerminals();
        send(CHANNELS.closed, id);
      },
      onAskClosed: (askId) => hooks?.answer(askId, 'release'),
      onDocument: (id, path) => {
        const snapshot = terminals.snapshot(id);
        if (!snapshot || !workspace.current().settings.openWrittenDocs) return;
        // Fora do projeto (planos e memorias do proprio Claude) nao e uma spec sua.
        if (isInside(projectRoot(snapshot.cwd), path) && !isInside(join(homedir(), '.claude'), path)) send(CHANNELS.docWritten, id, path);
      },
    }, (sessionId) => hasClaudeTranscript(sessionId), hooks?.config ?? null);
    foregroundTimer = setInterval(() => terminals.refreshForeground(), FOREGROUND_POLL_MS);
    foregroundTimer.unref();

    usage = new UsageService(undefined, (summary) => send(CHANNELS.usageUpdate, summary));

    pendingSession = workspace.current().terminals;
    scrollback = new ScrollbackStore(app.getPath('userData'));
    // So sobrevive o historico de quem ainda pode ser restaurado.
    scrollback.prune(new Set(pendingSession.flatMap((entry) => (entry.id ? [entry.id] : []))));
    adoptOrphans();
    const permitted = (permission: string) => ALLOWED_PERMISSIONS.has(permission);
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => callback(permitted(permission)));
    session.defaultSession.setPermissionCheckHandler((_contents, permission) => permitted(permission));
    registerIpc();
    createWindow();
    usage.start();
    subagents = new SubagentService(terminals, new ClaudeSubagentReader());
    subagents.start();
    worktreeStatus.start();
    docs.start();
    updater.start();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => app.quit());

  app.on('before-quit', (event) => {
    if (!confirmQuit(event, () => app.quit())) shutdown();
  });
  // Nenhum destes passa pelo before-quit: sem o flush, as ultimas edicoes
  // (ainda no debounce) se perderiam.
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    process.on(signal, () => {
      shutdown();
      app.quit();
    });
  }
  void app.whenReady().then(() => powerMonitor.on('shutdown', shutdown));
  // Um erro solto nao derruba os terminais, mas o que esta no debounce ja vai
  // para o disco, caso o processo morra logo depois.
  process.on('uncaughtException', (error) => {
    console.error('[main] erro nao tratado:', error);
    flushData();
  });
}
