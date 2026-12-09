export function librarySearchTerms(query: string) {
  return query.normalize("NFKC").toLowerCase().trim().split(/\s+/u).filter(Boolean);
}

export function matchesLibraryTerms(terms: readonly string[], fields: readonly (string | null | undefined)[]) {
  if (!terms.length) return true;
  const text = fields.join(" ").normalize("NFKC").toLowerCase();
  return terms.every((term) => text.includes(term));
}
