/** Адрес картинки для экспорта: чужие адреса идут через наш прокси, чтобы браузер мог их прочитать. */
export function proxied(url: string): string {
  if (!/^https?:\/\//i.test(url)) return url;
  try {
    if (new URL(url).origin === window.location.origin) return url;
  } catch {
    /* ignore */
  }
  return `/api/imgproxy?u=${encodeURIComponent(url)}`;
}

export const isTouchDevice = () =>
  typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));

export const safeName = (title: string, fallback: string) =>
  (title || fallback).replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || fallback;

/** Скачивание файла. Ссылка живёт долго, иначе на телефонах загрузка зависает. */
export function triggerDownload(blob: Blob, fileName: string): string {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 1000);
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
  return url;
}
