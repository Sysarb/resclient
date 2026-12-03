import terser from '@rollup/plugin-terser';

// Bundles the ES module build (es/) produced by tsc into UMD files.
export default {
	input: 'es/index.js',
	output: [
		{
			file: 'dist/resclient.js',
			name: 'resclient',
			format: 'umd',
			exports: 'named',
			sourcemap: true
		},
		{
			file: 'dist/resclient.min.js',
			name: 'resclient',
			format: 'umd',
			exports: 'named',
			sourcemap: true,
			plugins: [ terser() ]
		}
	]
};
