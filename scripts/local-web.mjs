// Local npm entry point. Never source shell files or pass unrelated .envrc values to Next.
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { parseEnv } from 'node:util';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const demo = args[0] === '--demo' || args[0] === '--demo-live';
const sample = args[0] === '--demo';
if (demo) args.shift();
const env = { ...process.env };
delete env.KP_DEMO;
if (demo) {
  const { setupDemo } = await import('./demo/setup.mjs');
  Object.assign(env, await setupDemo(root, !sample), { KP_DEMO: sample ? 'sample' : 'live' });
  if (sample) env.ANTHROPIC_API_KEY = '';
}
const host = args.findIndex(arg => arg === '--hostname' || arg === '-H');
if (host !== -1 && args[host + 1] === '127.0.0.1') args.splice(host, 2);
if (args.length && !(args.length === 2 && ['--port', '-p'].includes(args[0]) && /^\d+$/.test(args[1]))) {
  throw new Error('Use --port <number>. The local editor listens on 127.0.0.1.');
}
const port = args[1] || (demo ? (sample ? '4210' : '4211') : env.PORT || '3000');
if (env.ANTHROPIC_API_KEY === undefined) {
  try {
    const key = parseEnv(readFileSync(join(root, '.envrc'), 'utf8')).ANTHROPIC_API_KEY;
    if (key?.startsWith('sk-ant-') && !/\s/.test(key)) env.ANTHROPIC_API_KEY = key;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
console.log(`\n${demo ? 'Demo tour' : 'Local collection'}  http://127.0.0.1:${port}/${demo ? 'tour' : ''}`);
if (sample) console.log('Scripted demo answers. No AI requests are sent.');
else console.log(env.ANTHROPIC_API_KEY ? 'Anthropic key configured. Sending prompts uses your API account.' : 'AI needs ANTHROPIC_API_KEY.');
const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
const child = spawn(process.execPath, [next, 'dev', '--hostname', '127.0.0.1', '--port', port], {
  env, cwd: join(root, 'apps/web'), stdio: 'inherit',
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', code => { process.exitCode = code ?? 1; });
