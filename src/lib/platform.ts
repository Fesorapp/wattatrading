/**
 * Detección ligera de plataforma para los ajustes de interfaz en móvil.
 * En la WebView de Tauri Android el user agent incluye "Android".
 * La clase `mobile` en <html> la pone App.tsx al arrancar.
 */
export function isMobilePlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function isAndroidPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android/i.test(navigator.userAgent);
}
