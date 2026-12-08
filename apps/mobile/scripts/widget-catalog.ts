/**
 * Writes src/widgets/catalog.json, the widget declarations app.config.ts reads,
 * from src/widgets/registry.ts. app.config.ts cannot import TypeScript beyond
 * itself, so the registry reaches it through this file.
 * Run with `pnpm --filter @progress-graph/mobile widgets`.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { widgetDeclarations } from '../src/widgets/registry.ts';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'widgets', 'catalog.json');
writeFileSync(out, `${JSON.stringify(widgetDeclarations(), null, 2)}\n`);
console.log(`wrote src/widgets/catalog.json (${widgetDeclarations().length} widgets)`);
