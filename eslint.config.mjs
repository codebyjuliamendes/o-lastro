import tseslint from 'typescript-eslint';

// Regras de qualidade mínimas (sem estilo: formatação é do prettier). Sem type-aware lint nesta fase (custo/benefício).
export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', '.local/**'] },
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts', 'tools/**/*.ts', 'tests/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-console': ['error', { allow: ['error', 'log'] }],
      eqeqeq: 'error',
      'no-eval': 'error',
    },
  },
);
