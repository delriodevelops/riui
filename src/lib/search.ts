/** Normalize user-facing search input so accents and @mentions are easy to find. */
export function normalizeSearchText(value: string): string {
  return value.trim().replace(/^@/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
}
