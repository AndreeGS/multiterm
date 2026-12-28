import { createReadStream } from 'node:fs';

export interface FileCursor {
  /** Byte lido ate agora; transcricoes so crescem no fim. */
  offset: number;
}

const NEWLINE = 0x0a;

/**
 * Le do ponto onde parou ate `size`, mas so avanca o cursor ate a ultima
 * quebra de linha: uma linha ainda sendo escrita fica para a proxima passada
 * em vez de ser descartada como JSON quebrado. So as linhas que contem `mark`
 * viram string; o resto (tool results de varios MB) e pulado.
 */
export async function readNewLines(
  file: string,
  cursor: FileCursor,
  size: number,
  mark: Buffer,
  onLine: (line: string) => void,
): Promise<void> {
  const stream = createReadStream(file, { start: cursor.offset, end: size - 1 });
  let pending: Buffer = Buffer.alloc(0);
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
    let newline = pending.indexOf(NEWLINE);
    while (newline >= 0) {
      cursor.offset += newline + 1;
      if (pending.subarray(0, newline).includes(mark)) onLine(pending.toString('utf8', 0, newline));
      pending = pending.subarray(newline + 1);
      newline = pending.indexOf(NEWLINE);
    }
  }
}
