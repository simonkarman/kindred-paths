#!/usr/bin/env node
import { main } from './dist/index.js';

main(process.argv.slice(2)).catch(error => {
  const hint = error.message === 'fetch failed' ? 'Start npm run dev or check KP_SERVER_URL.' : '';
  console.error((error.message + ' ' + hint).trim());
  process.exitCode = 1;
});
