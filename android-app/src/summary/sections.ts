/** DIG-104 helpers for the sections sheet. */

export function toggleSection(hidden: string[], id: string): string[] {
  return hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id];
}

/** Same set of hidden sections, in any order. */
export function sameSections(a: string[], b: string[]): boolean {
  const x = new Set(a);
  return x.size === new Set(b).size && b.every((id) => x.has(id));
}
