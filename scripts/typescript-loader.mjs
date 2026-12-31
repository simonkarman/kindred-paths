import { createRequire } from 'node:module';
const ts = createRequire(new URL('../apps/web/package.json', import.meta.url))('typescript');
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve as pathResolve } from 'node:path';
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) specifier = pathToFileURL(pathResolve('apps/web/src', specifier.slice(2))).href;
  if ((specifier.startsWith('.') || specifier.startsWith('file:')) && context.parentURL) {
    const url = new URL(specifier, context.parentURL);
    for (const suffix of ['', '.ts', '/index.ts']) {
      try {
        const candidate = url.href + suffix;
        if ((await stat(fileURLToPath(candidate))).isFile()) return nextResolve(candidate, context);
      } catch { /* Try the next extension. */ }
    }
  }
  return nextResolve(specifier, context);
}
export async function load(url, context, nextLoad) {
  if (url.endsWith('.ts') && !url.includes('/node_modules/')) {
    const source = await readFile(fileURLToPath(url), 'utf8');
    return { format: 'module', shortCircuit: true, source: ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext }, fileName: url,
    }).outputText };
  }
  return nextLoad(url, context);
}
