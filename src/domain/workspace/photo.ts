/** Foto de fundo da janela. */
export interface PhotoSettings {
  /** Nome da copia guardada pelo app; `null` = sem foto. */
  readonly file: string | null;
  /** Intensidade da foto sobre a cor de fundo (0 a 1). */
  readonly opacity: number;
  /** Opacidade dos paineis e terminais por cima dela (0 a 1). */
  readonly panelOpacity: number;
  /** Desfoque, em px. */
  readonly blur: number;
}

/** Foto escolhida: o nome da copia e a imagem para mostrar. */
export interface Photo {
  readonly file: string;
  readonly url: string;
}

export const PHOTO_OPACITY = { min: 0.05, max: 1 } as const;
/** Abaixo disto o texto dos terminais some em qualquer foto clara. */
export const PANEL_OPACITY = { min: 0.3, max: 1 } as const;
export const PHOTO_BLUR = { min: 0, max: 30 } as const;

export const NO_PHOTO: PhotoSettings = { file: null, opacity: 0.6, panelOpacity: 0.8, blur: 0 };

export const PHOTO_EXTENSIONS = ['png', 'jpg', 'webp', 'avif', 'gif'] as const;
export type PhotoType = (typeof PHOTO_EXTENSIONS)[number];

/** Nome dado pelo proprio app (hash do conteudo): nunca um caminho. */
export function isPhotoFile(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{16}\.(?:png|jpg|webp|avif|gif)$/.test(value);
}

export function parsePhoto(raw: unknown): PhotoSettings {
  if (typeof raw !== 'object' || raw === null) return NO_PHOTO;
  const input = raw as Record<string, unknown>;
  const clamp = (value: unknown, { min, max }: { min: number; max: number }, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  return {
    file: isPhotoFile(input.file) ? input.file : null,
    opacity: clamp(input.opacity, PHOTO_OPACITY, NO_PHOTO.opacity),
    panelOpacity: clamp(input.panelOpacity, PANEL_OPACITY, NO_PHOTO.panelOpacity),
    blur: clamp(input.blur, PHOTO_BLUR, NO_PHOTO.blur),
  };
}

/** Tipo da imagem pelos primeiros bytes (a extensao do arquivo pode mentir); `null` = nao e uma aceita. */
export function photoType(bytes: Uint8Array): PhotoType | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (ascii(4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(8, 12))) return 'avif';
  if (/^GIF8[79]a$/.test(ascii(0, 6))) return 'gif';
  return null;
}

export function photoMime(type: PhotoType): string {
  return `image/${type === 'jpg' ? 'jpeg' : type}`;
}
