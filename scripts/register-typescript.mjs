// Minimal test-only loader for the plain core functions; no Next runtime involved.
import { register } from 'node:module';
register('./typescript-loader.mjs', import.meta.url);
