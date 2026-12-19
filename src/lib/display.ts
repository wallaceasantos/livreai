/** Removes leading emoji/glyphs from catalog labels for a cleaner UI. */
export function cleanLabel(label: string): string {
  return label.replace(/^[^\p{L}\p{N}]+/u, '').trim() || label;
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || 'você';
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return `${first}${last}`.toUpperCase();
}
