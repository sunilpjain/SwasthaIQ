import { readdirSync, readFileSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { join } from 'node:path';

/**
 * The production image installs `dependencies` only (Dockerfile: `pnpm deploy --prod`). A package
 * the app imports but lists under devDependencies passes every test, then crashes the server at
 * start-up (1 Dec 2026: @anthropic-ai/bedrock-sdk). This checks every import in app code.
 */

const ROOT = join(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
};

function appFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return appFiles(path);
    return /\.ts$/.test(name) && !/\.spec\.ts$/.test(name) ? [path] : [];
  });
}

/** "@scope/name/sub" → "@scope/name"; "name/sub" → "name". */
const packageOf = (spec: string) =>
  spec
    .split('/')
    .slice(0, spec.startsWith('@') ? 2 : 1)
    .join('/');

describe('runtime dependencies', () => {
  it('lists every package that app code imports under dependencies', () => {
    const missing = new Set<string>();
    for (const file of appFiles(join(ROOT, 'src'))) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|require\(\s*)['"]([^'"]+)['"]/g)) {
        const spec = m[1] ?? '';
        // Package names only (skips text in comments such as "Authorization: Bearer …").
        if (!/^(@[a-z0-9-]+\/)?[a-z0-9][a-z0-9._-]*(\/[\w./-]+)?$/.test(spec)) continue;
        if (spec.startsWith('node:')) continue;
        const name = packageOf(spec);
        if (builtinModules.includes(name)) continue;
        if (!pkg.dependencies[name]) missing.add(`${name} (${file.slice(ROOT.length + 1)})`);
      }
    }
    expect([...missing]).toEqual([]);
  });
});
