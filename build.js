import { build } from 'esbuild'
import { pluginId } from './core/identity.js'
await build({
  entryPoints: ['ui/plugin.jsx'],
  bundle: true,
  format: 'cjs',
  outfile: 'dist/client.js',
  target: 'es2022',
  platform: 'browser',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', '@deepseek-ai/dsh-client-ui-primitives/client'],
  loader: { '.css': 'text' },
  minify: true,
  banner: {
    js: `window.__ModuleLoader__.load({id:${JSON.stringify(pluginId)},factory:(require)=>{var module={exports:{}};var exports=module.exports;`,
  },
  footer: { js: 'return module.exports;}});' },
})
