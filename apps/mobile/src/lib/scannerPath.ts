/** A deep link may open the scanner, never supply a scan. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return /^progressgraph(?:-staging)?:\/*signin(?:[?#/]|$)/i.test(path) ? '/signin' : path;
}
