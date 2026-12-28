import type { ILink, ILinkProvider, Terminal } from '@xterm/xterm';
import { findMarkdownPaths } from '../../domain/docs/doc.js';

/** Quantas linhas quebradas pela largura ainda contam como uma so. */
const MAX_WRAPPED = 8;

/** Caminhos de `.md` impressos no terminal viram links que abrem o documento no app. */
export function markdownLinks(term: Terminal, open: (path: string) => void): ILinkProvider {
  return {
    provideLinks(y, callback) {
      const buffer = term.buffer.active;
      let first = y - 1;
      while (first > 0 && y - 1 - first < MAX_WRAPPED && buffer.getLine(first)?.isWrapped) first -= 1;
      // Um caminho pode atravessar a quebra: junta as linhas, lembrando de onde veio cada letra.
      let text = '';
      const cells: Array<{ x: number; y: number }> = [];
      for (let row = first; row < first + 2 * MAX_WRAPPED; row += 1) {
        const line = buffer.getLine(row);
        if (!line || (row > first && !line.isWrapped)) break;
        for (let x = 0; x < line.length; x += 1) {
          const cell = line.getCell(x);
          if (!cell || cell.getWidth() === 0) continue;
          const chars = cell.getChars() || ' ';
          for (let i = 0; i < chars.length; i += 1) cells.push({ x: x + 1, y: row + 1 });
          text += chars;
        }
      }
      const links = findMarkdownPaths(text)
        .map(({ path, index }): ILink => ({
          text: path,
          range: { start: cells[index]!, end: cells[index + path.length - 1]! },
          activate: () => open(path),
        }))
        .filter(({ range }) => range.start.y <= y && range.end.y >= y);
      callback(links.length > 0 ? links : undefined);
    },
  };
}
