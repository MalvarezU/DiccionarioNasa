/** Audios publicados mínimos para abrir el juego Escucha. */
export const ESCUCHA_MIN_AUDIO = 8

/** Gate de contenido: sin suficientes audios el tile queda bloqueado. */
export function isEscuchaUnlocked(audioCount: number): boolean {
  return audioCount >= ESCUCHA_MIN_AUDIO
}
