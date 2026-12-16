/**
 * Kolor tekstu na plakietce statusu: biały na ciemnych tłach (granat, ciemny niebieski, ciemna zieleń),
 * dla jasnych teł zwraca null — zostaje domyślny ciemny kolor z CSS. Przyjmuje kolor w postaci #rgb/#rrggbb;
 * inne zapisy (np. var(...)) są ignorowane.
 */
export function statusTextColor(background: string | null | undefined): string | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((background ?? '').trim());
  if (!hex) {
    return null;
  }
  const full = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1];
  const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance < 0.25 ? '#ffffff' : null;
}
