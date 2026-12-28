import { parseCanvasRect, type CanvasRect } from '../workspace/layout.js';
import { parseWorkspaceId } from '../workspace/workspace.js';

/** Documento Markdown aberto num painel. O app so guarda o caminho: o conteudo e o do arquivo. */
export interface Doc {
  readonly id: string;
  /** Caminho absoluto. */
  readonly path: string;
  /** Posicao na area livre; `null` ate o painel ser posicionado la. */
  readonly rect: CanvasRect | null;
  readonly workspaceId: string;
}

export interface DocPatch {
  rect?: CanvasRect | null;
  /** Mover para outro workspace (o main confere que ele existe). */
  workspaceId?: string;
}

/** Um `.md` do projeto, para a lista de "Abrir documento". */
export interface DocFile {
  readonly path: string;
  /** Caminho a partir da raiz do projeto. */
  readonly relative: string;
  readonly modifiedAt: number;
}

export type DocContent = { readonly text: string } | { readonly error: string };

const MARKDOWN = /\.(?:md|markdown|mdx)$/i;
const MAX_PATH = 4096;

export function isMarkdownPath(path: string): boolean {
  return MARKDOWN.test(path) && path.length <= MAX_PATH && !path.includes('\0');
}

export function applyDocPatch(doc: Doc, patch: DocPatch): Doc {
  return {
    ...doc,
    rect: patch.rect === undefined ? doc.rect : parseCanvasRect(patch.rect),
    workspaceId: patch.workspaceId === undefined ? doc.workspaceId : parseWorkspaceId(patch.workspaceId),
  };
}

/** Normaliza o arquivo de documentos abertos: entradas invalidas sao descartadas. */
export function parseDocs(raw: unknown): Doc[] {
  const list = (raw as { docs?: unknown } | null)?.docs;
  if (!Array.isArray(list)) return [];
  const docs: Doc[] = [];
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue;
    const input = item as Record<string, unknown>;
    if (typeof input.id !== 'string' || !input.id) continue;
    if (typeof input.path !== 'string' || !isMarkdownPath(input.path)) continue;
    docs.push({
      id: input.id,
      path: input.path,
      rect: parseCanvasRect(input.rect),
      workspaceId: parseWorkspaceId(input.workspaceId),
    });
  }
  return docs;
}

export interface PathMatch {
  readonly path: string;
  /** Posicao no texto. */
  readonly index: number;
}

/**
 * Caminhos de `.md` citados numa linha do terminal (`docs/spec.md`,
 * `Write(docs/spec.md)`, `~/notas.md:12`). Um `.md` dentro de uma URL fica
 * para o link da URL. Caminhos com espaco nao tem como ser reconhecidos.
 */
export function findMarkdownPaths(line: string): PathMatch[] {
  const matches: PathMatch[] = [];
  for (const word of line.matchAll(/[^\s"'`()<>[\]{}|,;│]+/g)) {
    if (word[0].includes('://')) continue;
    const found = /^[*_@]*((?:~\/|\/)?[\p{L}\p{N}_.@+~%/-]+\.(?:md|markdown|mdx))(?![\p{L}\p{N}_/-])/iu.exec(word[0]);
    if (!found?.[1]) continue;
    matches.push({ path: found[1], index: word.index + found[0].length - found[1].length });
  }
  return matches;
}
