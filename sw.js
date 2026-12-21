/* Tripsextant offline copy. It keeps only this site's own files, fonts and two code libraries, so your
   plans open without a connection. It never stores answers from the key server, Google Maps, Viator,
   flight or bank services: those requests are left alone and go straight to the network. */
const V='tripsextant-1',CORE=['./','manifest.webmanifest','favicon.svg','data/world-110m.json','data/us-states.json'];
const HERE=new URL('./',self.location.href);
const LIB=u=>(u.host==='cdnjs.cloudflare.com'&&/^\/ajax\/libs\/(d3|topojson)\/\d/.test(u.pathname))||(u.host==='cdn.jsdelivr.net'&&/^\/npm\/maplibre-gl@\d/.test(u.pathname))||u.host==='fonts.googleapis.com'||u.host==='fonts.gstatic.com';
const LIBS=['https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js','https://cdnjs.cloudflare.com/ajax/libs/topojson/3.0.2/topojson.min.js'];
const cors=u=>fetch(u,{mode:'cors',credentials:'omit'});
self.addEventListener('install',e=>{e.waitUntil((async()=>{
 const c=await caches.open(V);
 await Promise.all(CORE.map(u=>c.add(new Request(u,{cache:'reload'})).catch(()=>{})));
 await Promise.all(LIBS.map(u=>cors(u).then(r=>r.ok&&c.put(u,r)).catch(()=>{})));
 await self.skipWaiting();
})())});
self.addEventListener('activate',e=>{e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith('tripsextant-')&&k!==V)await caches.delete(k);
 await self.clients.claim();
})())});
const keep=async(k,r)=>{if(r&&r.ok&&r.type!=='opaque'){const c=await caches.open(V);await c.put(k,r.clone())}return r};
/* the page itself: newest first, the saved copy when there's no connection (or it's very slow) */
async function page(req){
 const c=await caches.open(V),net=fetch(req).then(r=>keep('./',r)),slow=new Promise(ok=>setTimeout(ok,6000));
 const r=await Promise.race([net.catch(()=>null),slow]);
 if(r)return r;
 return(await c.match('./'))||net;
}
/* files that never change under the same address: saved copy first, refreshed quietly */
async function file(req,own){
 const c=await caches.open(V),hit=await c.match(req.url),get=()=>(own?fetch(req):cors(req.url)).then(r=>keep(req.url,r));
 if(hit){if(own)get().catch(()=>{});return hit}
 return get().catch(e=>{if(own)throw e;return fetch(req)});
}
self.addEventListener('fetch',e=>{
 const req=e.request;if(req.method!=='GET')return;const u=new URL(req.url);
 if(req.mode==='navigate'&&u.origin===HERE.origin&&(u.pathname===HERE.pathname||u.pathname===HERE.pathname+'index.html')){e.respondWith(page(req));return}
 if(u.origin===HERE.origin&&u.pathname.startsWith(HERE.pathname)&&/\.(json|svg|png|webp|jpg|webmanifest)$/.test(u.pathname)){e.respondWith(file(req,true));return}
 if(LIB(u))e.respondWith(file(req,false));
});
