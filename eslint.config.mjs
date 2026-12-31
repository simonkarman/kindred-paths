// Shared lint rules for workspace packages and repository scripts.
import { defineConfig, globalIgnores } from 'eslint/config';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export const baseIgnores = globalIgnores([
  '**/node_modules/',
  '**/cdk.out/',
  '**/dist/',
  '**/.next/',
  '**/.next-demo/',
  '**/.next-live/',
  '.workspace/',
  '**/generated/',
  '**/out/',
  '**/external/',
  // apps/web has its own eslint.config.mjs (extends base + Next.js flat plugin) — lint it
  // via `npm run lint -w @kindred-paths/web` (also invoked by `npm run lint:all`). Ignoring
  // here avoids the root run trying to apply Next-specific rules with no plugin loaded.
  'apps/web/',
  // The collection is a separate repo cloned in; not our source. Leading slash anchors
  // this to the repo root — without it, this (like .gitignore's bare 'collection' bug,
  // fixed alongside this) would also match apps/web/src/core/collection/.
  '/collection/',
  // CardConjurer clone lives under packages/renderer/external (already covered by
  // '**/external/' above), plus rendered PNG cache and static-export artifacts.
  '.cache/',
]);

/**
 * The shared rule set. Consumers spread this into their own config so they can add
 * package-specific rules/overrides on top.
 */
export const baseRules = {
  ...js.configs.recommended.rules,
  ...tseslint.configs.recommended[0].rules,
  ...tseslint.configs.recommended[1].rules,
  ...tseslint.configs.recommended[2].rules,

  'max-len': ['error', {
    code: 150,
    ignoreComments: true,
    ignoreUrls: true,
    tabWidth: 2,
  }],

  'no-console': 'off',
  'no-param-reassign': 'off',
  'no-restricted-syntax': 'off',

  'no-use-before-define': ['error', {
    functions: false,
    classes: false,
    variables: true,
  }],

  'no-process-env': 'off', // v2 uses env vars pervasively; see comment above
  'no-await-in-loop': 'off',
  'prefer-destructuring': 'off',
  'comma-dangle': ['error', 'always-multiline'],
  'eol-last': ['error', 'always'],

  quotes: ['error', 'single', {
    avoidEscape: true,
  }],

  'no-trailing-spaces': 'error',
  semi: ['error', 'always'],
  'no-unreachable': 'error',
  'no-unexpected-multiline': 'error',
  indent: ['error', 2, { SwitchCase: 1 }],

  'space-infix-ops': ['error', {
    int32Hint: false,
  }],

  'object-curly-spacing': ['error', 'always'],
  'key-spacing': 'error',
  'space-in-parens': 'error',
  'no-multi-spaces': 'error',
  'comma-spacing': 'error',

  'no-multiple-empty-lines': ['error', {
    max: 1,
  }],

  'class-methods-use-this': 'off',

  'no-plusplus': ['error', {
    allowForLoopAfterthoughts: true,
  }],

  '@typescript-eslint/no-unused-vars': ['warn', {
    vars: 'all',
    args: 'none',
    varsIgnorePattern: '^_',
  }],

  'no-template-curly-in-string': 'off',
  'no-new': 'off',
  '@typescript-eslint/no-explicit-any': 'error',
};

export default defineConfig([
  baseIgnores,
  {
    files: ['**/*.{ts,tsx,mts,cts,js,mjs,cjs,jsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
      parser: tseslint.parser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
    },
    rules: baseRules,
  },
]);
