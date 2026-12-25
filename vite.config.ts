import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'

export default defineConfig({
  root: 'web',
  plugins: [react(),{
    name:'folio-offline-shell',apply:'build',enforce:'post',
    generateBundle(_,bundle){
      const files=Object.keys(bundle).filter(f=>/\.(js|css|woff2|svg)$/.test(f)).map(f=>'/'+f)
      const cache='folio-shell-'+createHash('sha256').update(files.join(',')).digest('hex').slice(0,16)
      this.emitFile({type:'asset',fileName:'sw.js',source:`
const name=${JSON.stringify(cache)}
const files=${JSON.stringify(['/',...files])}
self.addEventListener('install',e=>e.waitUntil(caches.open(name).then(c=>c.addAll(files))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('folio-shell-') && key!==name)await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url)
  if(e.request.method!=='GET'||u.origin!==location.origin||!files.includes(u.pathname))return
  e.respondWith(fetch(e.request).catch(async()=>await (await caches.open(name)).match(u.pathname)||Response.error()))
})
`})
    }
  }],
  build: { assetsInlineLimit:0, outDir: '../dist/web', emptyOutDir: true }
})
