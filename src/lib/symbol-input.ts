/** Preserve invalid input for validation. Unicode uppercasing can alias it to a real symbol. */
export function uppercaseSymbolInput(value: string): string {
  return value.replace(/[a-z]/g, letter => letter.toUpperCase());
}

/** Symbols are stored with the `.M` suffix; links and events may omit it. */
export function canonicalSymbol(symbol: string | undefined): string | undefined {
  const base = symbol?.trim().replace(/\.[Mm]$/, "");
  return base && /^[A-Za-z]{1,8}$/.test(base) ? `${base.toUpperCase()}.M` : undefined;
}
