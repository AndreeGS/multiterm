import { join } from 'node:path';
import { type Doc, parseDocs } from '../../domain/docs/doc.js';
import { readJson, saveJson } from './atomic-json.js';

/** Documentos abertos (so os caminhos), em docs.json. */
export class JsonDocsStore {
  private readonly file: string;

  constructor(userDataDir: string) {
    this.file = join(userDataDir, 'docs.json');
  }

  load(): Doc[] {
    return parseDocs(readJson(this.file));
  }

  /** `false` = nao gravou (ja foi registrado); quem chama tenta de novo. */
  save(docs: Doc[]): boolean {
    return saveJson(this.file, { docs });
  }
}
