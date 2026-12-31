import { createServer } from 'node:http';
import { resolve } from 'node:path';
import next from 'next';
import { S3Client } from '@aws-sdk/client-s3';
import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';
import { store } from './state.mjs';
import { authentication } from './auth.mjs';
import { gateway } from './gateway.mjs';

const root = '/tmp/kp-pilot/data';
process.env.KP_COLLECTION_PATH = root + '/collection';
process.env.KP_WORKSPACE_DIR = root + '/workspace';
process.env.KP_CACHE_DIR = '/tmp/kp-pilot/cache';
const env = process.env;
const app = next({ dev: false, dir: resolve('apps/web'), hostname: '127.0.0.1', port: 3100 });
await app.prepare();
const backend = createServer(app.getRequestHandler());
await new Promise(resolve => backend.listen(3100, '127.0.0.1', resolve));

const parameters = new SSMClient({});
let expires = 0;
const handle = gateway({
  root, query: env.KP_PUBLIC_QUERY, origin: env.KP_ORIGIN, auth: authentication(env),
  data: store(new S3Client({}), env.KP_BUCKET, root, '/app/seed.json'),
  async loadKey() {
    if (Date.now() < expires) return;
    const { Parameter } = await parameters.send(new GetParameterCommand({ Name: env.KP_AI_PARAMETER, WithDecryption: true }));
    if (!Parameter?.Value || Parameter.Type !== 'SecureString') throw new Error('Missing AI configuration');
    process.env.ANTHROPIC_API_KEY = Parameter.Value;
    expires = Date.now() + 300000;
  },
  proxy: (path, options) => fetch('http://127.0.0.1:3100' + path, { ...options, redirect: 'manual' }),
});
createServer((req, res) => req.url === '/health' ? res.end('ready') : handle(req, res)).listen(8080, '127.0.0.1');
