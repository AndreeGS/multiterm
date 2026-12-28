import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { isPhotoFile, photoMime, photoType, type Photo } from '../../domain/workspace/photo.js';

export const MAX_PHOTO_BYTES = 25 * 1024 * 1024;

/**
 * Fotos de fundo: o app guarda uma copia em `backgrounds/`, com o nome tirado
 * do conteudo, entao mover ou apagar a original nao tira o fundo do lugar.
 */
export class PhotoStore {
  private readonly dir: string;

  constructor(userDataDir: string) {
    this.dir = join(userDataDir, 'backgrounds');
  }

  /** Copia a imagem escolhida. Rejeita (com mensagem para o usuario) o que nao for imagem ou for grande demais. */
  import(source: string): Photo {
    if (statSync(source).size > MAX_PHOTO_BYTES) {
      throw new Error(`A imagem passa de ${MAX_PHOTO_BYTES / 1024 / 1024} MB. Escolha uma menor.`);
    }
    const bytes = readFileSync(source);
    const type = photoType(bytes);
    if (!type) throw new Error('Este arquivo nao e uma imagem PNG, JPG, WebP, AVIF ou GIF.');
    const file = `${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.${type}`;
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, file), bytes, { mode: 0o600 });
    return { file, url: dataUrl(bytes)! };
  }

  /** `null` = a copia sumiu (ou nao e mais uma imagem). */
  url(file: string): string | null {
    if (!isPhotoFile(file)) return null;
    try {
      return dataUrl(readFileSync(join(this.dir, file)));
    } catch {
      return null;
    }
  }

  /** Apaga as copias que nao sao mais o fundo. */
  prune(current: string | null): void {
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (name !== current && isPhotoFile(name)) rmSync(join(this.dir, name), { force: true });
    }
  }
}

/** Imagem como `data:` URL: a pagina so carrega imagens assim (CSP). SVG so pela extensao, dentro de `<img>` nao roda script. */
export function dataUrl(bytes: Buffer, name = ''): string | null {
  const type = photoType(bytes);
  const mime = type ? photoMime(type) : extname(name).toLowerCase() === '.svg' ? 'image/svg+xml' : null;
  return mime && `data:${mime};base64,${bytes.toString('base64')}`;
}
