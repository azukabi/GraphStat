export function newId(): string {
  return crypto.randomUUID();
}

/** "Group A", "Group B", … "Group Z", "Group AA", … */
export function letterName(i: number): string {
  let s = '';
  let n = i;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}
