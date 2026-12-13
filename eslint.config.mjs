import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.expo/**',
      '**/.expo-ci-*/**',
      '**/android/**',
      '**/ios/**',
      '**/coverage/**',
      '.pstack/**',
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
    files: ['apps/mobile/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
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
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react-native',
              importNames: ['Switch'],
              message: "Use Toggle from src/components/ui.tsx; React Native's Switch overhangs its track (AGENTS.md §2.4).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/mobile/**/*.{ts,tsx}'],
    // tokens.ts defines the scale. Widgets render through react-native-android-widget,
    // outside the app's tokens.
    ignores: ['apps/mobile/src/lib/tokens.ts', 'apps/mobile/src/widgets/**'],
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
