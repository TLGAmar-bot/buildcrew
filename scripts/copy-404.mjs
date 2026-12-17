// GitHub Pages serves 404.html for unknown paths. Shipping the SPA shell there
// lets deep links such as /<repo>/projects/123 load the app (Pages returns the
// shell; the client router renders the right screen). Also adds .nojekyll so
// files/folders starting with an underscore are published as-is.
import { copyFileSync, writeFileSync } from 'node:fs'

const dist = new URL('../dist/', import.meta.url)
copyFileSync(new URL('index.html', dist), new URL('404.html', dist))
writeFileSync(new URL('.nojekyll', dist), '')
console.log('GitHub Pages fallback written: dist/404.html + dist/.nojekyll')
