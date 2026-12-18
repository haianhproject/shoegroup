// Bundle local admin modules once. External services stay injectable for each isolated VM.
const path = require('node:path')
const { buildSync } = require('esbuild')
module.exports = buildSync({
  entryPoints: [path.resolve(__dirname, '../src/views/admin/adminStore.js')],
  bundle: true,
  write: false,
  format: 'cjs',
  target: 'node22',
  external: ['vue', '@/*'],
}).outputFiles[0].text
