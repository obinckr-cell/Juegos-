// Arma index.html: junta src/plantilla.html, src/estilos.css y src/juego.js (con three.js) en un solo archivo.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const out = await build({
  entryPoints: ['src/juego.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2019',
  legalComments: 'eof',
  write: false
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = readFileSync('src/estilos.css', 'utf8');
const html = readFileSync('src/plantilla.html', 'utf8')
  .replace('/*ESTILOS*/', () => css)
  .replace('/*JUEGO*/', () => js);
writeFileSync('index.html', html);
console.log('index.html listo: ' + Math.round(html.length / 1024) + ' KB');
