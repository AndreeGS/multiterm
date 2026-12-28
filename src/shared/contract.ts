/**
 * Contrato entre main e renderer. Compartilhado pelos tres bundles
 * (main, preload, renderer) para manter o IPC tipado em um lugar so.
 */
import type { PermissionAnswer } from '../domain/terminal/agent.js';
import type { ReplaySnapshot, TerminalSnapshot, TerminalSpec } from '../domain/terminal/types.js';
import type { UsageSummary } from '../domain/usage/types.js';
import type { Doc, DocContent, DocFile, DocPatch } from '../domain/docs/doc.js';
import type { Photo } from '../domain/workspace/photo.js';
import type { Note, NotePatch } from '../domain/notes/note.js';
import type { CanvasText, CanvasTextPatch } from '../domain/canvas/text.js';
import type { CanvasFrame, CanvasFramePatch } from '../domain/canvas/frame.js';
import type { TaskList, TaskListPatch } from '../domain/tasks/task-list.js';
import type { LayoutSizes, SavedTerminal } from '../domain/workspace/config.js';
import type { CanvasRect, CanvasView, GridLayoutId, LayoutId, TrackSizes } from '../domain/workspace/layout.js';
import type { Settings } from '../domain/workspace/settings.js';
import type { PaneColor } from '../domain/workspace/colors.js';
import type { PaneTabs } from '../domain/workspace/pane-tabs.js';
import type { TemplateInput, TerminalTemplate } from '../domain/workspace/template.js';
import type { GitInfo, MergeResult, WorktreeDiff, WorktreeInfo, WorktreeStatus } from '../domain/git/worktree.js';
import type { Workspace, WorkspaceSummary } from '../domain/workspace/workspace.js';

export interface BootstrapState {
  readonly workspaces: WorkspaceSummary[];
  /** Workspace em uso; layout, proporcoes e vista abaixo sao dele. */
  readonly activeWorkspace: string;
  readonly layout: LayoutId;
  readonly layoutSizes: LayoutSizes;
  readonly notes: Note[];
  readonly taskLists: TaskList[];
  /** Documentos Markdown abertos. */
  readonly docs: Doc[];
  /** Textos soltos da area livre. */
  readonly texts: CanvasText[];
  /** Molduras (grupos) da area livre. */
  readonly frames: CanvasFrame[];
  readonly recentDirs: string[];
  /** Comandos iniciais usados recentemente, mais recente primeiro. */
  readonly recentCommands: string[];
  readonly templates: TerminalTemplate[];
  readonly terminals: TerminalSnapshot[];
  /** Posicao de cada terminal na area livre, por id. */
  readonly terminalRects: Record<string, CanvasRect>;
  readonly canvasView: CanvasView | null;
  /** Ordem das abas e as divididas. */
  readonly paneTabs: PaneTabs;
  readonly settings: Settings;
  /** Terminais da sessao anterior, esperando o usuario restaurar ou descartar. */
  readonly pendingSession: SavedTerminal[];
  readonly defaultDir: string;
  readonly homeDir: string;
  readonly configPath: string;
  /** Arquivos de dados que estavam corrompidos nesta abertura (para avisar). */
  readonly recoveredFiles: readonly RecoveredFileNotice[];
  /** Versao nova ja baixada, esperando reiniciar; `null` = nenhuma. */
  readonly pendingUpdate: string | null;
  /** O app pode se atualizar sozinho (instalado por .deb ou AppImage)? */
  readonly canUpdate: boolean;
}

export interface RecoveredFileNotice {
  readonly file: string;
  /** `unreadable` = existe mas nao deu para ler (permissao, arquivo preso). */
  readonly reason: 'corrupt' | 'unreadable';
  /** Onde o arquivo foi guardado; `null` = nao deu para mover, e ele nao e regravado. */
  readonly movedTo: string | null;
  /** O conteudo foi restaurado do backup; `false` = comecou vazio. */
  readonly fromBackup: boolean;
}

export interface RestoredSession {
  readonly terminals: TerminalSnapshot[];
  readonly terminalRects: Record<string, CanvasRect>;
}

export interface MultiTermApi {
  bootstrap(): Promise<BootstrapState>;
  /** Abre o seletor de diretorio nativo. `null` se cancelado. */
  pickDirectory(startIn?: string): Promise<string | null>;

  /**
   * Com `worktreeBranch`, o main cria (ou reaproveita) um worktree com essa
   * branch e o terminal abre nele. Rejeita com a mensagem do git se falhar.
   */
  createTerminal(spec: TerminalSpec, worktreeBranch?: string): Promise<TerminalSnapshot>;
  closeTerminal(id: string): Promise<void>;
  restartTerminal(id: string, cwd?: string): Promise<void>;
  renameTerminal(id: string, name: string): Promise<void>;
  setTerminalColor(id: string, color: PaneColor | null): Promise<void>;
  interruptTerminal(id: string): Promise<void>;
  /** Programa rodando no terminal alem do shell (para confirmar ao fechar), ou `null`. */
  busyProgram(id: string): Promise<string | null>;
  /** O xterm desenhou `bytes` do output deste terminal (controle de fluxo). */
  ackOutput(id: string, bytes: number): void;
  /** Abre um link no navegador do sistema (so http, https e mailto). */
  openExternal(url: string): void;
  /** Guarda o historico serializado do terminal (para restaurar a sessao depois). */
  saveScrollback(id: string, text: string): void;
  /** Historico salvo de um terminal recem-restaurado; `null` = nenhum (ou ja entregue). */
  takeScrollback(id: string): Promise<string | null>;
  /** Caminho no disco de um arquivo arrastado para a janela (`''` = nao e um arquivo local). */
  pathForFile(file: File): string;
  /**
   * A fila de tarefas tem um proximo prompt para o agente deste terminal:
   * o fim da volta dele nao vira aviso, porque a fila responde.
   */
  setTerminalQueued(id: string, queued: boolean): void;
  /** Responde pelo app o pedido de permissao `askId` do terminal (`release` = deixar para o terminal). */
  answerPermission(id: string, askId: string, answer: PermissionAnswer): void;
  /** Marca que voce ja viu este terminal (limpa o pedido de atencao). */
  acknowledgeTerminal(id: string): void;
  writeTerminal(id: string, data: string): void;
  resizeTerminal(id: string, cols: number, rows: number): void;
  /** Output retido, para preencher o xterm ao anexar. */
  replayTerminal(id: string): Promise<ReplaySnapshot>;
  /** Persiste a posicao do terminal na area livre. */
  setTerminalRect(id: string, rect: CanvasRect | null): void;

  /** Repo e branch do diretorio (para oferecer o worktree no dialogo). */
  gitInfo(cwd: string): Promise<GitInfo>;
  /** O worktree tem mudancas nao commitadas? */
  worktreeDirty(worktree: WorktreeInfo): Promise<boolean>;
  /** Apaga a pasta do worktree (a branch fica). `force` descarta mudancas. */
  removeWorktree(worktree: WorktreeInfo, force: boolean): Promise<void>;
  /** Pede o status do worktree do terminal agora; a resposta vem por `onWorktreeStatus`. */
  requestWorktreeStatus(id: string): void;
  /** Diff do worktree do terminal contra a base (o main acha o worktree pelo id). */
  worktreeDiff(id: string): Promise<WorktreeDiff>;
  /** Commita tudo no worktree do terminal. Rejeita com a mensagem do git. */
  worktreeCommit(id: string, message: string): Promise<void>;
  /** Mescla a branch do worktree na base, na copia principal. */
  worktreeMerge(id: string): Promise<{ base: string; result: MergeResult }>;
  /** Envia a branch e abre um PR (gh) contra a base; devolve a URL. */
  worktreeOpenPr(id: string): Promise<string>;
  /** Abre o diretorio do terminal (ou o arquivo do documento) no editor das configuracoes; erro = mensagem para o usuario. */
  openInEditor(id: string): Promise<string | null>;

  /** Salva (ou substitui, pelo nome) um template; devolve a lista atualizada. */
  saveTemplate(input: TemplateInput): Promise<TerminalTemplate[]>;
  deleteTemplate(id: string): Promise<TerminalTemplate[]>;

  /** Passa a usar outro workspace; devolve o layout e a vista dele. */
  switchWorkspace(id: string): Promise<Workspace>;
  /** `null` se ja ha o maximo de workspaces. Nao troca para ele. */
  createWorkspace(name: string): Promise<Workspace | null>;
  renameWorkspace(id: string, name: string): Promise<WorkspaceSummary[]>;
  setWorkspaceColor(id: string, color: PaneColor): void;
  /**
   * Apaga o workspace e tudo dele (fecha os terminais, apaga notas, tarefas,
   * textos e grupos). Devolve o workspace em uso depois; `null` se recusou
   * (era o ultimo).
   */
  deleteWorkspace(id: string): Promise<Workspace | null>;
  moveTerminalToWorkspace(id: string, workspaceId: string): Promise<void>;

  /** Sobe de novo os terminais da sessao anterior, nas mesmas posicoes. */
  restoreSession(): Promise<RestoredSession>;
  discardSession(): Promise<void>;

  setLayout(layout: LayoutId): void;
  /** Persiste as proporcoes de uma grade depois de arrastar um divisor. */
  setLayoutSizes(layout: GridLayoutId, sizes: TrackSizes): void;
  /** Persiste a ordem das abas e as divididas. */
  setPaneTabs(tabs: PaneTabs): void;
  /** Persiste pan/zoom da area livre (o main agrupa as escritas). */
  setCanvasView(view: CanvasView): void;
  /** Persiste tema e tamanhos de fonte (o renderer ja aplicou). */
  setSettings(settings: Settings): void;

  createNote(): Promise<Note>;
  /** Fire-and-forget: chamado a cada tecla; o main agrupa as escritas. */
  updateNote(id: string, patch: NotePatch): void;
  deleteNote(id: string): Promise<void>;

  /**
   * Abre um `.md` (ou devolve o que ja esta aberto). Caminho relativo vale a
   * partir do terminal ou documento `fromId`. Rejeita se o arquivo nao existe.
   */
  openDoc(path: string, fromId: string | null): Promise<Doc>;
  readDoc(id: string): Promise<DocContent>;
  /** Imagem local citada pelo documento, como `data:` URL; `null` = remota ou ilegivel. */
  readDocImage(id: string, src: string): Promise<string | null>;
  /** Os `.md` do projeto do terminal ou documento `fromId`, do mais recente ao mais antigo. */
  listDocs(fromId: string | null): Promise<{ root: string; files: DocFile[] }>;
  updateDoc(id: string, patch: DocPatch): void;
  /** Fecha o painel; o arquivo fica. */
  closeDoc(id: string): Promise<void>;
  /** O arquivo de um documento aberto mudou no disco. */
  onDocChanged(listener: (id: string) => void): () => void;
  /** O Claude do terminal criou um `.md` no projeto. */
  onDocWritten(listener: (terminalId: string, path: string) => void): () => void;

  /** Escolhe a foto de fundo; `null` se cancelar. Rejeita se nao for uma imagem aceita. */
  pickPhoto(): Promise<Photo | null>;
  /** Foto guardada, como `data:` URL; `null` = sumiu. */
  photoUrl(file: string): Promise<string | null>;

  createTaskList(): Promise<TaskList>;
  /** Fire-and-forget, como as notas. */
  updateTaskList(id: string, patch: TaskListPatch): void;
  deleteTaskList(id: string): Promise<void>;

  /** Cria um texto vazio na area livre, na posicao do mundo dada. */
  createText(x: number, y: number): Promise<CanvasText>;
  /** Fire-and-forget, como as notas. */
  updateText(id: string, patch: CanvasTextPatch): void;
  deleteText(id: string): Promise<void>;

  /** Cria uma moldura na area livre, no retangulo do mundo dado. */
  createFrame(rect: CanvasRect): Promise<CanvasFrame>;
  /** Fire-and-forget, como os textos. */
  updateFrame(id: string, patch: CanvasFramePatch): void;
  deleteFrame(id: string): Promise<void>;

  /** Consumo local de tokens (nao e percentual do limite do plano). */
  getUsage(): Promise<UsageSummary>;
  refreshUsage(): void;

  /** Output de todos os terminais, agrupado a cada ~16ms: `[id, data, seq]`. */
  onTerminalData(listener: (batch: TerminalOutput[]) => void): () => void;
  onTerminalUpdate(listener: (snapshot: TerminalSnapshot) => void): () => void;
  onTerminalClose(listener: (id: string) => void): () => void;
  onUsageUpdate(listener: (summary: UsageSummary) => void): () => void;
  /** Reinicia o app instalando a versao baixada. */
  installUpdate(): void;
  /** Uma versao nova foi baixada e instala ao reiniciar. */
  onUpdateReady(listener: (version: string) => void): () => void;
  /** Clicou na notificacao de um terminal: trazer ele para a tela. */
  onFocusTerminal(listener: (id: string) => void): () => void;
  /** `+novos ~alterados ↑frente` de um terminal com worktree; `null` = indisponivel. */
  onWorktreeStatus(listener: (id: string, status: WorktreeStatus | null) => void): () => void;
}

/** Output de um terminal num lote; `seq` e o do ultimo chunk incluido. */
export type TerminalOutput = readonly [id: string, data: string, seq: number];

export const CHANNELS = {
  bootstrap: 'app:bootstrap',
  pickDirectory: 'app:pick-directory',
  setLayout: 'workspace:set-layout',
  setLayoutSizes: 'workspace:set-layout-sizes',
  setCanvasView: 'workspace:set-canvas-view',
  setSettings: 'workspace:set-settings',
  workspaceSwitch: 'workspace:switch',
  workspaceCreate: 'workspace:create',
  workspaceRename: 'workspace:rename',
  workspaceSetColor: 'workspace:set-color',
  setPaneTabs: 'workspace:set-pane-tabs',
  workspaceDelete: 'workspace:delete',
  sessionRestore: 'session:restore',
  sessionDiscard: 'session:discard',

  noteCreate: 'note:create',
  noteUpdate: 'note:update',
  noteDelete: 'note:delete',

  docOpen: 'doc:open',
  docRead: 'doc:read',
  docImage: 'doc:image',
  docList: 'doc:list',
  docUpdate: 'doc:update',
  docClose: 'doc:close',
  docChanged: 'doc:changed',
  docWritten: 'doc:written',

  photoPick: 'photo:pick',
  photoUrl: 'photo:url',

  taskListCreate: 'tasks:create',
  taskListUpdate: 'tasks:update',
  taskListDelete: 'tasks:delete',

  textCreate: 'text:create',
  textUpdate: 'text:update',
  textDelete: 'text:delete',

  frameCreate: 'frame:create',
  frameUpdate: 'frame:update',
  frameDelete: 'frame:delete',

  gitInfo: 'git:info',
  worktreeDirty: 'git:worktree-dirty',
  worktreeRemove: 'git:worktree-remove',
  worktreeStatus: 'git:worktree-status',
  worktreeStatusRequest: 'git:worktree-status-request',
  worktreeDiff: 'git:worktree-diff',
  worktreeCommit: 'git:worktree-commit',
  worktreeMerge: 'git:worktree-merge',
  worktreeOpenPr: 'git:worktree-open-pr',
  openInEditor: 'terminal:open-editor',

  templateSave: 'template:save',
  templateDelete: 'template:delete',

  usageGet: 'usage:get',
  usageRefresh: 'usage:refresh',
  usageUpdate: 'usage:update',
  updateReady: 'app:update-ready',
  installUpdate: 'app:install-update',

  create: 'terminal:create',
  close: 'terminal:close',
  restart: 'terminal:restart',
  rename: 'terminal:rename',
  setColor: 'terminal:set-color',
  moveTerminal: 'terminal:move-workspace',
  interrupt: 'terminal:interrupt',
  setQueued: 'terminal:set-queued',
  answerPermission: 'terminal:answer-permission',
  saveScrollback: 'terminal:save-scrollback',
  takeScrollback: 'terminal:take-scrollback',
  openExternal: 'app:open-external',
  ackOutput: 'terminal:ack-output',
  busyProgram: 'terminal:busy-program',
  focusTerminal: 'terminal:focus',
  acknowledge: 'terminal:acknowledge',
  write: 'terminal:write',
  resize: 'terminal:resize',
  replay: 'terminal:replay',
  setRect: 'terminal:set-rect',

  data: 'terminal:data',
  update: 'terminal:update',
  closed: 'terminal:closed',
} as const;
