/** Match complete codes, fragments, or unpadded numeric fragments without numeric precision loss. */
export function matchesOvertimeCode(code: string, search: string): boolean {
  const haystack = code.toUpperCase();
  const needle = search.trim().toUpperCase();
  if (!needle) return true;
  if (/^HE-\d{6,}$/.test(needle)) return haystack.includes(needle);
  const number = needle.replace(/^HE[-\s]?/, "");
  if (/^\d+$/.test(number)) {
    const actual = /^HE-(\d+)$/.exec(haystack)?.[1];
    return !!actual && actual.replace(/^0+(?=\d)/, "").includes(number.replace(/^0+(?=\d)/, ""));
  }
  return haystack.includes(needle);
}
