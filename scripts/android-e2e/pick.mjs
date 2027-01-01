// Which pages to walk through: `node pick.mjs <file>`, with one changed path per line, or `all`, or names of
// pages. Prints the jobs as the JSON of a matrix. A page's own files choose that page, shared ones choose
// every page, and files that belong to neither choose nothing. Pages and their files are in pages.json.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { pages, shared } = JSON.parse(readFileSync(new URL('pages.json', import.meta.url), 'utf8'));
const under = (paths) => (file) => paths.some((path) => (path.endsWith('/') ? file.startsWith(path) : file === path));

export function pick(lines) {
  const wanted = new Set();
  for (const line of lines.map((one) => one.trim()).filter((one) => one && !one.includes('/__tests__/'))) {
    const own = Object.keys(pages).filter((name) => line === name || under(pages[name].paths)(line));
    if (own.length) own.forEach((name) => wanted.add(name));
    else if (line === 'all' || under(shared)(line)) Object.keys(pages).forEach((name) => wanted.add(name));
  }
  return [...wanted].flatMap((page) => pages[page].parts.map((part) => ({ page, part })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(pick(readFileSync(process.argv[2], 'utf8').split('\n'))));
