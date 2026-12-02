import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import tseslint from 'typescript-eslint';

export default tseslint.config(
	{
		ignores: [ 'lib/', 'es/', 'dist/', 'types/', 'coverage/', 'examples/' ]
	},
	js.configs.recommended,
	...tseslint.configs.recommended,
	{
		files: [ 'src/**/*.ts' ],
		plugins: {
			'@stylistic': stylistic
		},
		rules: {
			// Resource data is loosely typed JSON, and some internals use any.
			'@typescript-eslint/no-explicit-any': 'off',
			'@typescript-eslint/no-unused-vars': [ 'error', { args: 'none', caughtErrors: 'none' }],
			'@typescript-eslint/no-non-null-assertion': 'off',
			'no-constant-condition': [ 'error', { checkLoops: false }],
			'prefer-const': 'off',

			// Style rules carried over from the previous .eslintrc
			'@stylistic/semi': [ 'error', 'always' ],
			'@stylistic/indent': [ 'error', 'tab', {
				SwitchCase: 0,
				ObjectExpression: 1,
				MemberExpression: 1,
				VariableDeclarator: 1,
				FunctionDeclaration: { parameters: 'first' },
				ArrayExpression: 'first'
			}],
			'@stylistic/brace-style': [ 'error', '1tbs', { allowSingleLine: true }],
			'@stylistic/list-style': [ 'error', {
				singleLine: { spacing: 'always' },
				overrides: {
					'()': 'off',
					'<>': 'off'
				}
			}],
			'@stylistic/comma-spacing': [ 'error', { before: false, after: true }],
			'@stylistic/linebreak-style': [ 'error', 'unix' ],
			'@stylistic/no-multi-spaces': [ 'error' ],
			'@stylistic/space-infix-ops': [ 'error' ],
			'@stylistic/space-in-parens': [ 'error', 'never' ],
			'@stylistic/keyword-spacing': [ 'error', { before: true, after: true }],
			'@stylistic/arrow-spacing': [ 'error', { before: true, after: true }],
			'@stylistic/block-spacing': [ 'error' ],
			'@stylistic/eol-last': [ 'error', 'always' ],
			'@stylistic/no-multiple-empty-lines': [ 'error', { max: 2, maxEOF: 1 }],
			'@stylistic/key-spacing': [ 'error' ],
			'no-dupe-keys': [ 'error' ],
			'no-dupe-args': [ 'error' ],
			'no-self-assign': [ 'error' ],
			'no-useless-escape': [ 'error' ],
			'yoda': [ 'error' ],
			'no-unreachable': [ 'warn' ],
			'no-debugger': [ 'warn' ]
		}
	},
	{
		files: [ 'src/**/*.test.ts' ],
		rules: {
			'no-prototype-builtins': 'off',
			'@typescript-eslint/no-unused-expressions': 'off'
		}
	}
);
