import js from '@eslint/js';
import nextPlugin from '@next/eslint-plugin-next';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/.expo/**',
      '**/.expo-ci-*/**',
      '**/android/**',
      '**/ios/**',
      '**/coverage/**',
      '.pstack/**',
      '**/next-env.d.ts',
      '**/expo-env.d.ts',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  {
    files: ['**/*.{js,cjs}'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}', 'apps/mobile/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { '@next/next': nextPlugin },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
      // App Router only: there is no pages/ directory for this rule to scan.
      '@next/next/no-html-link-for-pages': 'off',
    },
  },
  {
    files: ['apps/mobile/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Animated',
          property: 'timing',
          message:
            'Animated.timing is quantized to 60fps on RN 0.76. Use a critically damped Animated.spring (useNativeDriver: true) for 120Hz (AGENTS.md §2.4).',
        },
      ],
    },
  },
  {
    files: ['apps/mobile/**/*.{ts,tsx}'],
    // tokens.ts defines the scale and theme.tsx the one shared shadow. Widgets render
    // through react-native-android-widget, outside the app's tokens. profile.tsx is
    // being rewritten on a parallel branch; drop it from this list once it uses RADIUS.
    ignores: ['apps/mobile/src/lib/tokens.ts', 'apps/mobile/src/lib/theme.tsx', 'apps/mobile/src/widgets/**', 'apps/mobile/app/profile.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "Property[key.name=/^border\\w*Radius$/][value.type='Literal']",
          message: 'Use a RADIUS token from src/lib/tokens.ts, not a literal corner radius.',
        },
        {
          selector: "Property[key.name='elevation'][value.value>0]",
          message: 'No drop shadows on mobile. Use surfaces.sunken / surfaces.raised and hairlines.',
        },
      ],
    },
  },
);
