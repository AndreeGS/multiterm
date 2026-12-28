import { existsSync, statSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isMarkdownPath, type DocContent, type DocFile } from '../../domain/docs/doc.js';
import { dataUrl, MAX_PHOTO_BYTES } from '../persistence/photo-store.js';

const MAX_DOC_BYTES = 2 * 1024 * 1024;
/** Limites da varredura do projeto: uma pasta enorme nao pode segurar a lista. */
const MAX_DIRS = 4000;
const MAX_FILES = 500;
const MAX_DEPTH = 8;
const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'release', 'vendor', 'target', 'venv', '__pycache__', 'coverage']);
/** Pastas ocultas ficam de fora, menos as que costumam guardar documentos do projeto. */
const HIDDEN_WITH_DOCS = new Set(['.claude', '.github', '.specify', '.kiro', '.cursor']);

/**
 * Arquivo de um caminho como ele aparece no terminal: absoluto, com `~`, ou
 * relativo a `cwd`. Relativo que nao existe ali e procurado nas pastas acima
 * ate a raiz do repositorio (o agente cita a partir da raiz). `null` = nao achou.
 */
export function resolveMarkdown(raw: string, cwd: string): string | null {
  if (!isMarkdownPath(raw)) return null;
  const path = raw.startsWith('~/') ? join(homedir(), raw.slice(2)) : raw;
  if (isAbsolute(path)) return isFile(path) ? resolve(path) : null;
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    const candidate = resolve(dir, path);
    if (isFile(candidate)) return candidate;
    if (existsSync(join(dir, '.git')) || dir === homedir() || dir === dirname(dir)) return null;
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** `path` esta dentro de `dir`? */
export function isInside(dir: string, path: string): boolean {
  const from = relative(resolve(dir), resolve(path));
  return from !== '' && from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from);
}

/** Raiz do repositorio de `dir`, ou o proprio `dir` fora de um. */
export function projectRoot(dir: string): string {
  for (let at = resolve(dir); at !== homedir() && at !== dirname(at); at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return at;
  }
  return resolve(dir);
}

export async function readMarkdown(path: string): Promise<DocContent> {
  try {
    const info = await stat(path);
    if (!info.isFile()) return { error: 'Nao e um arquivo.' };
    if (info.size > MAX_DOC_BYTES) return { error: `Arquivo grande demais (${(info.size / 1024 / 1024).toFixed(1)} MB) para abrir aqui.` };
    return { text: (await readFile(path, 'utf8')).replace(/^\uFEFF/, '') };
  } catch (error) {
    return { error: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'O arquivo nao existe mais.' : (error as Error).message };
  }
}

/** Imagem citada por um documento, relativa a ele. Remota ou de outro tipo: `null`. */
export async function readDocImage(docPath: string, src: string): Promise<string | null> {
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(src)) return null;
  try {
    const path = resolve(dirname(docPath), decodeURIComponent(src.split(/[?#]/)[0]!));
    const info = await stat(path);
    if (!info.isFile() || info.size > MAX_PHOTO_BYTES) return null;
    return dataUrl(await readFile(path), path);
  } catch {
    return null;
  }
}

/** Os `.md` do projeto, do mexido por ultimo ao mais antigo. */
export async function listMarkdown(root: string): Promise<DocFile[]> {
  const found: string[] = [];
  let level = [root];
  let visited = 0;
  // Por niveis: se bater no limite, faltam os mais fundos, nao os da raiz.
  for (let depth = 0; depth <= MAX_DEPTH && level.length > 0; depth += 1) {
    const next: string[] = [];
    for (const dir of level) {
      if (visited >= MAX_DIRS || found.length >= MAX_FILES) break;
      visited += 1;
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (entry.isFile() && isMarkdownPath(entry.name)) found.push(join(dir, entry.name));
        else if (entry.isDirectory() && !SKIP.has(entry.name)
          && (!entry.name.startsWith('.') || HIDDEN_WITH_DOCS.has(entry.name))) next.push(join(dir, entry.name));
      }
    }
    level = next;
  }
  const files = await Promise.all(found.slice(0, MAX_FILES).map(async (path) => ({
    path,
    relative: relative(root, path),
    modifiedAt: await stat(path).then((info) => info.mtimeMs, () => 0),
  })));
  return files.sort((a, b) => b.modifiedAt - a.modifiedAt);
}
