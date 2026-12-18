'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
const seedMatch=html.match(/<script[^>]*id=["']engine-payload["'][^>]*>([\s\S]*?)<\/script>/i);
if(!seedMatch)throw Error('index.html V6 yang berisi engine-payload diperlukan');
const seed=JSON.parse(seedMatch[1]);
const script=Array.from(html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)).map(x=>x[1]).find(x=>x.includes('function calculate(rows,width,cut)'));
if(!script||!script.includes('const seed=JSON.parse'))throw Error('Mesin V6 tidak ditemukan');
const calculate=new Function(script.slice(0,script.indexOf('const seed=JSON.parse'))+'\nreturn calculate;')();
const SOURCES={Hongkong:['https://hkwap.store/','https://menarahk.site/'],Sydney:['https://sydneywap.online/','https://sydneyviptours.online/'],Singapore:['https://sgpsku.live/','https://tarikpaito.com/']};
const dateNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function nextDate(m,date){const d=new Date(date+'T12:00:00Z');do{d.setUTCDate(d.getUTCDate()+1)}while(m==='Singapore'&&[2,5].includes(d.getUTCDay()));return d.toISOString().slice(0,10)}
function nextPos(r,width){return {w:r.w+Number(r.c===width-1),c:(r.c+1)%width}}
function expectedCol(m,date){const d=new Date(date+'T12:00:00Z').getUTCDay();return m==='Singapore'?[1,3,4,6,0].indexOf(d):(d+6)%7}
// Parse only the expected Paito grid, never execute downloaded HTML/scripts.
function parseGrid(src,width){const t=src.match(/<table\b[^>]*\bid\s*=\s*["']drawing-table["'][^>]*>([\s\S]*?)<\/table>/i);if(!t)throw Error('Tabel drawing-table tidak ditemukan');const grid=[];for(const r of t[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){const cells=[];for(const td of r[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)){const cl=td[1].match(/\bclass\s*=\s*["']([^"']*)["']/i);if(!cl||!cl[1].split(/\s+/).includes('asu'))continue;const v=td[2].replace(/<[^>]*>/g,'').replace(/&nbsp;|&#160;/gi,'').trim();cells.push(v)}if(!cells.length)continue;const block=width*4;if(cells.length%block!==0||cells.length>block*12)throw Error('Lebar tabel berbeda: '+cells.length+' sel angka di baris '+(grid.length+1)+' (blok '+block+')');for(let offset=0;offset<cells.length;offset+=block){const g=[];for(let c=0;c<width;c++){const digits=cells.slice(offset+c*4,offset+c*4+4);g.push(digits.every(v=>/^\d$/.test(v))?digits.join(''):null)}grid.push(g)}}if(grid.length<2)throw Error('Arsip sumber terlalu pendek');return grid}
// Locate a UNIQUE ten-result anchor in the identical weekday columns. Reject gaps,
// conflicts, ambiguous anchors, or future dates. Calendar dates inferred from anchor.
function aligned(m,rows,grid,width,today){const anchor=rows.slice(-10);if(anchor.length!==10)throw Error('Anchor kurang');const last=anchor.at(-1),flat=grid.flat(),hits=[];if(expectedCol(m,last.date)!==last.c)throw Error('Kolom kalender tidak konsisten');for(let i=9;i<flat.length;i++){if(i%width!==last.c)continue;let ok=true;for(const a of anchor){let offset=(last.w-a.w)*width+last.c-a.c;if(i-offset<0||flat[i-offset]!==a.result){ok=false;break}}if(ok)hits.push(i)}if(hits.length!==1)throw Error('Anchor 10 result tidak unik/cocok');let out=[],d=last.date;for(let j=hits[0]+1;j<flat.length&&out.length<30;j++){if(!flat[j]){if(flat.slice(j+1).some(Boolean))throw Error('Sumber memiliki celah setelah anchor');break}d=nextDate(m,d);if(d>today)throw Error('Tanggal hasil melewati hari ini');if(j%width!==expectedCol(m,d))throw Error('Hari sumber tidak konsisten');out.push({date:d,result:flat[j]})}return out}
async function fetchHTML(url){const r=await fetch(url,{signal:AbortSignal.timeout(10000),redirect:'error',headers:{'Accept':'text/html','User-Agent':'PaitoArchiveReader/1.0'}});if(!r.ok)throw Error('HTTP '+r.status);if(!(r.headers.get('content-type')||'').includes('html'))throw Error('Bukan HTML');let b=[],n=0;for await(const c of r.body){n+=c.length;if(n>2500000)throw Error('HTML terlalu besar');b.push(Buffer.from(c))}return Buffer.concat(b).toString('utf8')}
function merge(m,records){const cfg=seed[m],rows=cfg.rows.map(r=>({...r}));verifyRows8(m,rows.at(-1).date,records,dateNow());for(const x of records){const p=rows.at(-1);if(x.date!==nextDate(m,p.date)||!/^\d{4}$/.test(x.result))throw Error('Urutan database tidak valid');rows.push({...nextPos(p,cfg.width),date:x.date,result:x.result})}return rows}
const extraFeeds={
 Sydney:['https://angkahokiofficial.com/data/sdy/','https://grab4dofficial.com/keluaran/sdy/','https://livedrawsdy.work/data20syd.php'],
 Hongkong:['https://angkahokiofficial.com/data/hk/'],
 Singapore:['https://angkahokiofficial.com/data/sgp/']
};
function datedFeed(src,rows,m,today){
 const records=new Map(),months='jan feb mar apr mei jun jul agu sep okt nov des'.split(' ');
 const plain=s=>s.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/g,' ').trim().replace(/\s+/g,' ');
 for(const tr of src.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
  const cells=Array.from(tr[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi),x=>plain(x[1]));
  const a=cells[0]?.match(/^(\d{1,2})[ /-]([a-z]+|\d{1,2})[ /-](20\d\d)$/i);
  if(!a)continue;
  const month=Number(a[2])||months.indexOf(a[2].slice(0,3).toLowerCase())+1;
  const date=a[3]+'-'+String(month).padStart(2,'0')+'-'+a[1].padStart(2,'0');
  const value=(/^(senin|selasa|rabu|kamis|jumat|jum.at|sabtu|minggu|sydney-\d+)$/i.test(cells[1])?cells[2]:cells[1])?.replace(/\s/g,'');
  if(!/^\d{4}$/.test(value)||date>today)continue;
  if(records.has(date)&&records.get(date)!==value)throw Error('Konflik pada tanggal '+date);
  records.set(date,value);
 }
 let date=rows.at(-1).date;
 for(let i=1;i<=2;i++){
  if(records.get(date)!==rows.at(-i).result)throw Error('Dua hasil terakhir belum cocok');
  do{date=new Date(Date.parse(date)-86400000).toISOString().slice(0,10)}while(expectedCol(m,date)<0);
 }
 const out=[];
 for(date=nextDate(m,rows.at(-1).date);records.has(date)&&out.length<30;date=nextDate(m,date))out.push({date,result:records.get(date)});
 return out;
}
function consensus(feeds){
 let active=feeds.filter(x=>x.rows),matched=[];
 if(new Set(active.map(x=>host8(x.url))).size!==active.length)throw Error('Domain sumber ganda');
 if(active.length<2)throw Error('Hanya '+active.length+' sumber terbaca. Menunggu dua sumber.');
 for(let i=0;i<30;i++){
  const votes=active.filter(x=>x.rows[i]);
  if(new Set(votes.map(x=>x.rows[i].date+'-'+x.rows[i].result)).size>1)throw Error('Hasil berbeda pada '+votes[0].rows[i].date);
  if(votes.length<2)break;
  matched.push({...votes[0].rows[i],urls:votes.map(x=>x.url)});
 }
 return matched;
}
async function collect(m,rows,width){
 const today=dateNow();
 const feeds=await Promise.all([...SOURCES[m],...extraFeeds[m]].map(async url=>{
  try{
   const html=await retry8(url);
   const items=SOURCES[m].includes(url)?aligned(m,rows,parseGrid(html,width),width,today):datedFeed(html,rows,m,today);
   verifyRows8(m,rows.at(-1).date,items,today);return {url,rows:items};
  }catch(e){return {url,error:e.message}}
 }));
 const count=feeds.filter(x=>x.rows).length;
 console.info('Feed '+m+' '+feeds.map(x=>new URL(x.url).hostname+' '+(x.rows?'OK '+x.rows.length:x.error)).join(' | '));
 const matched=consensus(feeds);
 verifyRows8(m,rows.at(-1).date,matched,today);
 const pending=feeds.some(x=>x.rows?.length>matched.length);
 return {matched,count,pending};
}

function matchSources(a,b){let out=[];for(let i=0;i<Math.min(a.length,b.length);i++){if(a[i].date!==b[i].date||a[i].result!==b[i].result)throw Error('Dua sumber berbeda — tidak disimpan');out.push(a[i])}return out}
function packet(m,rows){const cfg=seed[m],r=calculate(rows,cfg.width,cfg.cut);checkMethods8(r.detail.slice(0,-2));validatePick8(r.bbfs);return {target:nextDate(m,rows.at(-1).date),base:r.base,main:r.main,reserve:r.reserve,head:r.head,tail:r.tail,bbfs:r.bbfs,pair:r.pair,twin:r.twin,sniper:r.sniper,detail:r.detail}}
function score(p,result){return [...new Set([p.main,p.reserve,p.head,p.tail])].some(d=>result.slice(-2).includes(d))}
// V7 reuses V6's 35 methods. Only training weights are cached across test dates.
const auditSource=script.slice(script.indexOf('function calculate('),script.indexOf('const seed=JSON.parse'))
 .replace('function calculate(rows,width,cut)','function auditCalc(rows,width,cut,frozen)')
 .replace('const weights=methods.map','const weights=frozen||methods.map');
if(!auditSource.includes('weights=frozen'))throw Error('Versi mesin tidak cocok');
const auditCalc=new Function(auditSource+';return auditCalc')();
// Exact upper binomial tail in log space, plus a descriptive Wilson interval.
function accuracy8(h,n,p){
 if(!Number.isInteger(h)||!Number.isInteger(n)||n<1||h<0||h>n||!(p>0&&p<1))throw Error('Input statistik tidak valid');
 const z=1.959963984540054,r=h/n,den=1+z*z/n,center=(r+z*z/(2*n))/den;
 const half=z*Math.sqrt((r*(1-r)+z*z/(4*n))/n)/den;
 let term=n*Math.log1p(-p),tail=0;
 for(let i=0;i<=n;i++){
  if(i>=h)tail+=Math.exp(term);
  term+=Math.log((n-i)/(i+1))+Math.log(p)-Math.log1p(-p);
 }
 return {lo:Math.max(0,center-half),hi:Math.min(1,center+half),raw:Math.min(1,tail),adjusted:Math.min(1,tail*540)};
}
function checkMethods8(list){
 if(list.length!==35||new Set(list.map(x=>x[0])).size!==35)throw Error('Daftar rumus tidak lengkap atau ganda');
 for(const [label,p,w] of list){
  if(!label||!Number.isFinite(w)||w<0||w>1||!(p==='—'||(/^\d{1,2}$/.test(p)&&new Set(p).size===p.length)))throw Error('Keluaran rumus tidak valid · '+label);
 }
}
function validatePick8(b){
 if(typeof b!=='string'||!/^\d{5}$/.test(b)||new Set(b).size!==5)throw Error('Paket lima digit tidak valid');
 return b;
}

function auditSeries(rows,width,cut,compute){
 const history=[],recent=[],lift=[],count=[];
 let fixed;
 for(let i=cut;i<=rows.length;i++){
  const v=compute(rows.slice(0,i),width,cut,fixed);
  const methods=v.detail.slice(0,-2);checkMethods8(methods);
  if(!fixed)fixed=methods.map(x=>x[2]);
  const equal=Array(10).fill(0),adaptive=equal.slice();
  const samples=methods.map(([label,p],j)=>{
   if(p==='—'||!p)return null;
   const weight=count[j]>=20?Math.max(0,lift[j]/(count[j]+30)):0;
   for(const d of p){equal[d]+=1/p.length;adaptive[d]+=weight/p.length}
   return {p,expected:1-(1-p.length/10)**2};
  });
  const rank=a=>Array.from({length:10},(_,i)=>i).sort((x,y)=>a[y]-a[x]||x-y).slice(0,5).join('');
  const picks=[v.bbfs,rank(equal),adaptive.some(Boolean)?rank(adaptive):v.bbfs];
  picks.forEach(validatePick8);if(i===rows.length)return {history,picks,methods};
  const y=rows[i].result.slice(-2);
  samples.forEach((s,j)=>{
   if(!s)return;
   s.head=Number(s.p.includes(y[0]));s.tail=Number(s.p.includes(y[1]));s.hit=Number([...s.p].some(d=>y.includes(d)));
   lift[j]=(lift[j]||0)+s.hit-s.expected;count[j]=(count[j]||0)+1;
  });
  recent.push(samples);
  if(recent.length>100)recent.shift().forEach((s,j)=>{if(s){lift[j]-=s.hit-s.expected;count[j]--}});
  history.push({i:i+1,date:rows[i].date||'',actual:rows[i].result,picks,samples});
 }
}
function pair8(a,b){
 return /^\d$/.test(a)&&/^\d$/.test(b)?a+'/'+b:'—';
}
function parity8(d){
 if(!/^[0-9]$/.test(String(d)))return '—';
 return Number(d)%2?'Ganjil':'Genap';
}
function evaluate(b,r){
 const y=r.slice(-2),kh=[b[2],b[0]].includes(y[0]),et=[b[3],b[1]].includes(y[1]);
 return [y.includes(b[0]),b[2]===y[0],b[3]===y[1],[...y].every(d=>b.includes(d)),b.slice(0,2)===y,[b[0]+b[1],b[1]+b[0]].includes(y),parity8(b[2])===parity8(y[0]),kh,et,kh&&et];
}
function refreshArchive(){
 const markets=Object.keys(seed);
 const all=markets.map(m=>[m,entryRows(m)]).sort((a,b)=>b[1].at(-1).date.localeCompare(a[1].at(-1).date)||a[0].localeCompare(b[0]));
 const known=new Map(archive.filter(x=>x.d).map(x=>[x.m+'-'+x.i+'-'+x.v,x.d]));
 const data=all.flatMap(([m,r])=>r.map((x,i)=>({m,i:i+1,d:x.date||known.get(m+'-'+(i+1)+'-'+x.result)||'',v:x.result})));
 const changed=archive.length!==data.length||all.some(([m,r])=>archive.filter(x=>x.m===m).at(-1)?.v!==r.at(-1).result);
 if(changed){archive.splice(0,archive.length,...data);pg=0}
 const stats=document.querySelectorAll('.stats b');
 [data.length,all.reduce((s,[m,r])=>s+r.length-seed[m].cut,0),data.filter(x=>x.d).length].forEach((v,i)=>stats[i].textContent=v.toLocaleString('id-ID'));
 const box=document.getElementById('dates71');
 const fmt=d=>new Date(d+'T12:00:00Z').toLocaleDateString('id-ID',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Jakarta'});
 const lines=all.map(([m,rows])=>{
  const last=rows.at(-1),target=nextDate(m,last.date);
  const a=document.createElement('button');a.type='button';
  a.innerHTML='<small>'+m+'</small><b>'+last.result+'</b><span>'+fmt(last.date)+'</span><small>Berikutnya · '+fmt(target)+'</small>';
  a.onclick=()=>{const s=document.getElementById('market7');s.value=m;s.dispatchEvent(new Event('change'));document.getElementById('audit7').scrollIntoView({behavior:'smooth'})};
  return a;
 });
 box.replaceChildren(...lines);
 const m=document.getElementById('market7').value;
 if(el('market').value!==m){el('market').value=m;pg=0;el('search').value=''}
 draw();
}

function panel(){
 const root=document.getElementById('audit7'),q=id=>root.querySelector('#'+id);
 const names=['V6 berbobot','Setara','Adaptif 100'],metrics=['Tunggal','Kepala','Ekor','BBFS 5','2D tepat','2D bolak-balik','Kepala ganjil/genap','KPL (2 pilihan)','EKR (2 pilihan)','KPL + EKR (2 per posisi)'];
 const pct=x=>(100*x).toFixed(2).replace('.',',')+'%';
 const table=(headers,body)=>'<div class="scroll7"><table><thead><tr>'+headers.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+body.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 let key='',data,exportRows;
 function render(){
  const m=q('market7').value,c=seed[m],rows=entryRows(m),last=rows.at(-1);
  refreshArchive();
  const k=m+JSON.stringify(rows.slice(c.cut));
  if(k!==key){data=auditSeries(rows,c.width,c.cut,auditCalc);key=k}
  const n=Number(q('window7').value),h=data.history.slice(-n),N=h.length;
  const locked=marketSnapshotCache.filter(s=>s.market===m&&s.eligible===true&&/^\d{4}$/.test(s.actual)&&/^\d{5}$/.test(s.package?.bbfs)).sort((a,b)=>a.target.localeCompare(b.target));
  const active=marketSnapshotCache.find(s=>s.market===m&&s.target===nextDate(m,last.date)&&s.package?.base===last.result);
  const b=active?.package.bbfs||data.picks[0];
  if(!/^\d{5}$/.test(b))throw Error('Paket tidak valid');
  q('info7').textContent=last.date+'  ·  '+last.result+'  →  '+nextDate(m,last.date)+'  ·  '+(active?.eligible?'Terkunci sebelum tanggal target':active?'Tercatat di luar batas waktu':'Simulasi')+'  ·  '+rows.length+' hasil';
  q('cards7').innerHTML=['Utama','Cadangan','Kepala','Ekor','BBFS','2D BB'].map((l,i)=>'<div><small>'+l+'</small><b>'+[b[0],b[1],pair8(b[2],b[0]),pair8(b[3],b[1]),b,b[0]+b[1]+' / '+b[1]+b[0]][i]+'</b></div>').join('');
  q('head8').textContent='Prediksi kepala · '+m+' · '+nextDate(m,last.date);
  q('headValue8').textContent=parity8(b[2]).toUpperCase();
  const stats=(a,j)=>metrics.map((_,t)=>a.reduce((s,x)=>s+Number(evaluate(x.picks[j],x.actual)[t]),0));
  const totals=names.map((_,j)=>stats(h,j));
  const base=[.19,.10,.10,.25,.01,.02,.50,.20,.20,.04];
  q('test7').innerHTML=table(['Kategori',...names,'Acak'],metrics.map((l,t)=>[l,...totals.map(a=>pct(a[t]/N)+' <small>('+a[t]+')</small>'),pct(base[t])]));
  q('headRate8').textContent='Uji historis V6 · '+totals[0][6]+'/'+N+' cocok ('+pct(totals[0][6]/N)+') · Acak 50%';
  const results8=names.flatMap((name,j)=>metrics.map((label,t)=>{
   const hits=totals[j][t],s=accuracy8(hits,N,base[t]);
   return {name,label,hits,s,baseline:base[t]};
  }));
  const significant=results8.filter(r=>r.s.adjusted<.05);
  q('verdict8').textContent=significant.length?significant.length+' perbandingan melewati ambang uji historis. Periksa lagi pada hasil baru.':'Belum ada metode yang terbukti melampaui acak pada periode ini.';
  const pv=x=>x<.0001?'< 0,0001':x.toFixed(4).replace('.',',');
  q('tests8').innerHTML=table(['Model','Kategori','Cocok','Akurasi','Rentang 95%','Acak','p terkoreksi'],results8.map(({name,label,hits,s,baseline})=>[name,label,hits+'/'+N,pct(hits/N),pct(s.lo)+' – '+pct(s.hi),pct(baseline),pv(s.adjusted)]));
  const qa=window.auditQuality8?.[m];
  const skipped=data.methods.filter(x=>x[1]==='—').map(x=>x[0]);
  q('checks8').textContent='35 rumus diperiksa · '+(35-skipped.length)+' menghasilkan digit'+(skipped.length?' · Tanpa pilihan saat ini — '+skipped.join(', '):'')+'. '+(qa?'Hasil tambahan diperiksa urutannya — '+qa.checked+'. Catatan terkunci yang dikeluarkan dari statistik — '+qa.excluded+'. Sumber hasil terakhir — '+(qa.hosts.join(', ')||'metadata belum tersedia')+'.':'Audit lokal tanpa verifikasi server.');
  q('csv8').onclick=()=>download('uji-'+m+'-'+N+'.csv',[['model','kategori','cocok','n','akurasi','batas_bawah_95','batas_atas_95','acak','p_mentah','p_bonferroni'],...results8.map(({name,label,hits,s,baseline})=>[name,label,hits,N,hits/N,s.lo,s.hi,baseline,s.raw,s.adjusted])]);
  q('summary7').textContent=N+' putaran uji dari '+data.history.length+' tersedia. Angka dalam kurung menunjukkan jumlah cocok.';
  q('locked7').textContent=locked.length?'V6 terkunci sebelum tanggal target · '+locked.length+' hasil selesai. '+metrics.slice(0,7).map((x,j)=>x+' '+locked.filter(s=>evaluate(s.package.bbfs,s.actual)[j]).length+'/'+locked.length).join(' · '):'Belum ada hasil terkunci yang selesai di data ini.';
  const agg=(a,j)=>{const s=a.map(x=>x.samples[j]).filter(Boolean);if(!s.length)return null;
   const hits=s.reduce((v,x)=>v+x.hit,0),exp=s.reduce((v,x)=>v+x.expected,0)/s.length;
   return {head:s.reduce((v,x)=>v+x.head,0),tail:s.reduce((v,x)=>v+x.tail,0),position:s.reduce((v,x)=>v+x.p.length/10,0)/s.length,hits,n:s.length,rate:hits/s.length,exp,gap:hits/s.length-exp}};
  const half=Math.floor(N/2),span=Math.min(30,half);
  const pp=g=>(g>0?'+':'')+(g*100).toFixed(1).replace('.',',')+' pp';
  const results=data.methods.map(([name,p],j)=>{
   const a=agg(h,j),u=agg(h.slice(-span),j),v=agg(h.slice(-2*span,-span),j);
   const trend=u&&v&&u.n>=5&&v.n>=5?u.gap-v.gap:null;
   return {name,p,a,trend};
  }).sort((a,b)=>(b.a?.gap??-2)-(a.a?.gap??-2));
  q('methods7').innerHTML=table(['Rumus','Digit kini','Cocok / Uji','Lewat','Kepala','Ekor','Acak per posisi','Gabungan','Acak gabungan','Selisih','Tren'],results.map(({name,p,a,trend})=>[name,p,a?a.hits+' / '+a.n:'—',N-(a?.n||0),a?pct(a.head/a.n):'—',a?pct(a.tail/a.n):'—',a?pct(a.position):'—',a?pct(a.rate):'—',a?pct(a.exp):'—',a?pp(a.gap):'—',trend===null?'—':'<span style="color:'+(trend<0?'#ffa99d':'#73dec6')+'">'+pp(trend)+'</span>']));
  q('trend7').textContent='Tren membandingkan selisih dari acak pada dua blok terakhir, masing-masing '+span+' putaran. Minimal 5 sampel per blok. pp = poin persentase.';
  exportRows=[['pasaran','urutan','tanggal','hasil',...names,'KPL utama/cadangan','EKR utama/cadangan','prediksi_paritas_kepala','aktual_paritas_kepala',...metrics],...h.slice().reverse().map(x=>[m,x.i,x.date||archive.find(v=>v.m===m&&v.i===x.i)?.d||'',x.actual,...x.picks,pair8(x.picks[0][2],x.picks[0][0]),pair8(x.picks[0][3],x.picks[0][1]),parity8(x.picks[0][2]),parity8(x.actual[2]),...evaluate(x.picks[0],x.actual).map(Number)])];
 }
 q('market7').onchange=()=>{$('engine-market').value=q('market7').value;$('engine-market').dispatchEvent(new Event('change'));render()};
 q('window7').onchange=render;
 q('csv7').onclick=()=>download('audit-v8-'+q('market7').value+'.csv',exportRows);
 const update=()=>{q('market7').value=$('engine-market').value;render()};
 window.refreshAudit=update;
 $('engine-market').value='Hongkong';
 renderEngine();
 update();
}
function recordedRows(m,rows,snapshots){
 const byDate=new Map(snapshots.filter(s=>s.market===m).map(s=>[s.target,s]));
 const out=[];
 for(let i=rows.length-2;i>=0&&out.length<19;i--){
  const base=rows[i],next=rows[i+1],s=byDate.get(next.date);
  if(!next.date||!s||s.package?.base!==base.result||!s.created_at)continue;
  const instant=Date.parse(s.created_at);
  if(!Number.isFinite(instant)||instant>=Date.parse(next.date+'T00:00:00+07:00')+86400000)continue;
  if(s.actual!=null&&s.actual!==next.result)continue;
  out.push({s,from:base.date,to:next.date,actual:next.result});
 }
 return out;
}
function prior20(m,rows,cfg,latest,tbody){
 const pending=nextDate(m,rows.at(-1).date);
 if(window.localTracking8){
  const key='paito-local-picks-v8-'+m;
  try{
   const list=JSON.parse(localStorage.getItem(key)||'[]');
   if(Array.isArray(list)){
    if(!list.some(x=>x.target===pending)){
     const {base,main,reserve,head,tail,bbfs,pair,twin,sniper}=latest;
     list.push({market:m,target:pending,created_at:new Date().toISOString(),eligible:false,package:{base,main,reserve,head,tail,bbfs,pair,twin,sniper}});
     localStorage.setItem(key,JSON.stringify(list));
    }
    marketSnapshotCache=marketSnapshotCache.filter(x=>x.market!==m).concat(list);
   }
  }catch{}
 }
 const history=recordedRows(m,rows,marketSnapshotCache);
 for(const {s,from,to,actual} of history){
  const verified=s.eligible===true&&s.actual===actual&&typeof s.hit==='boolean';
  const hit=verified?s.hit:[s.package.main,s.package.reserve,s.package.head,s.package.tail].some(d=>actual.slice(-2).includes(d));
  drawTrackingRow(tbody,{p:s.package,from:from||'Arsip',to,actual,
   label:verified?'Snapshot tercatat':'Tercatat · di luar WR',
   status:verified?(hit?'MASUK ✓':'TIDAK'):(hit?'MASUK*':'TIDAK*'),
   statusClass:hit?'state-hit':'state-miss'});
 }
 const count=tbody.rows.length;
 const note=tbody.closest('.market-strip').querySelector('.market-strip-heading > div:first-child small');
 note.textContent=count+' / 20 baris · Terbaru di atas';
}
function marketWR8(m,through){
 const valid=marketSnapshotCache.filter(s=>s.market===m&&s.eligible===true&&s.target<=through&&/^\d{4}$/.test(s.actual)&&typeof s.hit==='boolean');
 const n=valid.length,h=valid.filter(s=>s.hit).length;
 return {n,h,label:n?'WR '+(100*h/n).toLocaleString('id-ID',{maximumFractionDigits:1})+'%':'WR —'};
}
function showWR8(m,tbody){
 const heading=tbody.closest('.market-strip').querySelector('.market-strip-heading');
 let box=heading.querySelector('.market-wr');
 if(!box){
  box=document.createElement('div');box.className='market-wr';
  box.innerHTML='<strong></strong><small></small>';
  heading.insertBefore(box,heading.querySelector('button'));
 }
 const w=marketWR8(m,'9999-12-31');
 box.querySelector('strong').textContent=w.label;
 box.querySelector('small').textContent=w.n?w.h+' dari '+w.n+' masuk · 4 pilihan':'Belum ada hasil terkunci';
 box.dataset.ready=String(w.n>0);
}
function upgrade(source,online){
 const box=`<style>
 #dates71{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr));gap:10px;margin:12px 0}
 #dates71 button{display:grid;text-align:left;grid-template-columns:1fr auto;align-items:center;background:#122234;padding:14px;border:1px solid #335366;color:#fff}
 #dates71 button:hover{border-color:#6fe2c5}#dates71 b{font-size:27px;letter-spacing:2px;color:#82e4c8;grid-row:1/3;grid-column:2}
 #dates71 small:first-child{font-size:15px;font-weight:700;color:#f0ce91}#dates71 small:last-child{grid-column:1/-1;margin-top:6px}
 #audit7{border-top:3px solid #5dd9bc;margin:18px 0;padding:clamp(12px,2vw,24px);background:linear-gradient(130deg,#132736,#111b29 60%);font-variant-numeric:tabular-nums}
 #audit7 h2{font-size:22px;margin:0}#audit7 h3{margin:18px 0 2px}#audit7 p{margin:5px 0 12px;color:#b6c9db}
 #audit7 .tools7{display:flex;gap:8px;align-items:center;flex-wrap:wrap}#audit7 select,#audit7 button{font-size:14px;padding:9px 12px}
 .headParity8{display:grid;grid-template-columns:1fr auto;align-items:center;background:#0c1b28;padding:10px 14px;margin-top:14px;gap:3px 12px}
 .headParity8 strong{grid-column:2;grid-row:1/3;font-size:21px}
 .headParity8 small{font-size:13px;color:#c2d7ea}
 @media(max-width:640px){.headParity8{display:flex;flex-direction:column;align-items:start}}
 .track-table{min-width:1170px}
 .track-table thead th:nth-child(5){width:52px}
 .track-table thead th:nth-child(6){width:77px}
 .track-table thead th:nth-child(7){width:90px}
 .track-table thead th:nth-child(8){width:107px;white-space:normal}
 .track-table thead th:nth-child(9){width:110px}
 .track-table thead th:nth-child(10){width:167px}
 .track-table thead th:nth-child(11){width:67px}
 .track-table thead th:nth-child(12){width:95px}
 #cards7{display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin-top:14px}
 #cards7 div{background:#0a1521;border:1px solid #2b4354;border-radius:9px;padding:12px}
 #cards7 b{display:block;color:#80e4cc;font-size:clamp(17px,2vw,23px)}
 #audit7 table{width:100%;min-width:630px}#audit7 td,#audit7 th{text-align:right;white-space:nowrap;padding:9px}
 #audit7 td:first-child,#audit7 th:first-child{text-align:left}#audit7 td:nth-child(2){color:#f7d48d}
 #audit7 .scroll7{overflow:auto;max-height:470px}#audit7 summary{cursor:pointer;font-weight:650;color:#8ae4d0}#audit7 details{margin-top:14px}#locked7{border-left:2px solid #e5bd72;padding-left:12px;margin-top:14px!important}
 @media(max-width:760px){#cards7{grid-template-columns:repeat(3,1fr)}#cards7 div{padding:7px}#audit7 .scroll7{max-width:calc(100vw - 64px)}}
 </style><h2 style="margin-top:18px">Hasil terbaru</h2><div id="dates71"></div><section id="audit7"><small class="gold">V7 &nbsp; / &nbsp; EVALUASI PER PASARAN</small>
 <h2>Bedah rumus</h2><p id="info7">Memuat hasil…</p>
 <div class="tools7"><select id="market7" aria-label="Pasaran"><option>Hongkong</option><option>Sydney</option><option>Singapore</option></select>
 <select id="window7" aria-label="Periode uji">${[5,7,14,30,100,0].map(n=>'<option value="'+n+'" '+(!n?'selected':'')+'>'+(n?n+' putaran':'Semua putaran uji')+'</option>').join('')}</select><button id="csv7">Unduh CSV ↓</button></div>
 <div class="headParity8"><small id="head8"></small><strong id="headValue8"></strong><small id="headRate8"></small></div><div id="cards7"></div><h3>Uji historis berurutan</h3><p id="summary7"></p><div id="test7"></div>
 <div style="border-left:3px solid #74d9bd;background:#0c1b28;padding:12px;margin-top:14px"><strong id="verdict8"></strong><p id="checks8" style="margin:5px 0 0;overflow-wrap:anywhere"></p></div>
 <details><summary>Uji akurasi dan rentang 95%</summary>
 <p>Uji binomial satu arah membandingkan kecocokan dengan digit acak independen dan seragam. Koreksi Bonferroni mencakup 540 perbandingan per evaluasi (3 pasaran × 6 periode × 3 model × 10 kategori). Ambang p terkoreksi di bawah 0,05. Rentang Wilson 95% berlaku per baris, tanpa koreksi.</p>
 <div id="tests8"></div><p>Data historis pernah dipakai untuk menilai model. Pemeriksaan berulang dari waktu ke waktu dapat memberi sinyal kebetulan. Gunakan hasil terkunci berikutnya untuk konfirmasi.</p>
 <button id="csv8">Unduh statistik CSV ↓</button></details><p id="locked7"></p>
 <details><summary>Periksa 35 rumus dan tren</summary><p>Lewat berarti rumus tidak memberikan digit. Akurasi per posisi memakai putaran yang menghasilkan pilihan. Gabungan cocok jika setidaknya satu digit pilihan muncul di dua posisi terakhir.</p><p id="trend7"></p><div id="methods7"></div></details>
 <details><summary>Cara membaca hasil</summary>
 <p>KPL dan EKR ditulis utama/cadangan. Cadangan kepala diambil dari tunggal utama, cadangan ekor dari CDG. Ganjil atau genap mengikuti digit kepala utama. Statistik dua pilihan pada baris lama dihitung ulang dari angka V6. Angka 0 termasuk genap.</p><p>Kartu mengikuti urutan V6. Tunggal cocok di salah satu dari dua posisi akhir. Kepala dan ekor memakai digit peringkat tiga dan empat sesuai label V6. BBFS harus memuat kedua digit akhir. Status lama di tabel tracking mencakup empat pilihan sekaligus.</p>
 <p>Ketiga metode memakai 35 rumus yang sama. V6 memakai bobot tetap dari data pelatihan. Setara membagi satu poin tiap rumus di antara digitnya. Adaptif menghitung kelebihan kecocokan terhadap acak dari maksimal 100 putaran uji sebelumnya, dibagi jumlah sampel ditambah 30, minimal 20 sampel. Bobot negatif menjadi nol. Jika semua nol, dipakai V6.</p>
 <p>Setiap hasil dinilai setelah pilihan dihitung. Acak mengasumsikan digit independen seragam. Untuk setiap rumus dengan k digit unik, peluang cocok adalah 1 − (1 − k/10)². Rumus kosong dilewati. Selisih kecil atau tren pendek belum membuktikan keunggulan. Model aktif tetap V6.</p>
 <p>Rekap terkunci menggunakan seluruh catatan server yang memenuhi syarat, terpisah dari filter simulasi. CSV berisi urutan lima digit per model dan indikator cocok V6. Tanggal kosong berarti arsip hanya punya urutan. Impor kolom digit sebagai teks agar nol awal terjaga.</p></details></section>`;
 return source.replace('function drawTrackingRow(',pair8.toString()+'\n'+parity8.toString()+'\n'+'window.localTracking8='+(!online)+';\n'+recordedRows.toString()+'\n'+prior20.toString()+'\n'+marketWR8.toString()+'\n'+showWR8.toString()+'\nfunction drawTrackingRow(')
 .replace(/  const priorRows=rows\.slice\(0,-1\);[\s\S]*?\n  }\n }\n}/,'  prior20(m,rows,cfg,results[m],tbody);\n }\n}')
 .replaceAll('<th scope="col">2D BB</th>','<th scope="col">2D BB</th><th scope="col">Kpl Ganjil / Genap</th>')
 .replace('r.main,r.reserve,r.head,r.tail,r.bbfs','r.main,r.reserve,pair8(r.head,r.main),pair8(r.tail,r.reserve),r.bbfs')
 .replaceAll('colspan="11"','colspan="12"')
 .replace('tr.append(cell)}\n const actual=document.createElement',`tr.append(cell);
 if(key==='head'){
  cell.textContent=pair8(data.p.head,data.p.main);
 }else if(key==='pair'){
  const pred=parity8(data.p.head),tag=document.createElement('td');
  tag.className='parity8';
  tag.textContent=pred.toUpperCase();
  tr.append(tag)
 }else if(key==='tail'){cell.textContent=pair8(data.p.tail,data.p.reserve)}
 }
 const actual=document.createElement`)
 .replace(/\* Catatan lama dihitung ulang[^<]+/,'* Di luar WR. Tabel bertambah sejak pencatatan dimulai, maksimal 20 baris termasuk prediksi terbaru. Arsip lengkap tetap disimpan.')
 .replaceAll('Snapshot terbaru &amp; catatan sebelumnya','Sejak awal pencatatan')
 .replace('</head>','<style>.track-scroll{max-height:min(62vh,540px);overflow:auto}.track-table thead th{position:sticky;top:0;z-index:2}</style></head>')
 .replace('tbody.replaceChildren();','tbody.replaceChildren();showWR8(m,tbody);')
 .replace('lead.append(strong,meta);',`const w=marketWR8(tbody.dataset.trackingRows,data.to.startsWith('No.')?'':data.to);
 const badge=document.createElement('small');badge.className='row-wr';
 badge.textContent=w.label+(w.n?' · '+w.h+'/'+w.n:'')+(data.actual?' · hingga tanggal hasil':' · sementara');
 lead.append(strong,meta,badge);`)
 .replace('Per pasaran, format baris seperti contoh. Result, periode, angka metode, hasil masuk, dan status disajikan dalam satu baris.', 'KPL dan EKR ditulis utama/cadangan. Ganjil atau genap mengikuti kepala utama. WR menghitung hasil yang dikunci sebelum tanggal undian. Masuk jika minimal satu dari empat pilihan cocok di kepala atau ekor. Setiap undian dihitung sekali. Pending dan rekonstruksi dilewati. WR tiap baris bersifat kumulatif, bukan peluang prediksi.')
 .replace('</head>',`<style>
 #market-dashboard .market-strip-heading{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center}
 .market-strip-heading .track-open{justify-self:end}
 .market-wr{display:flex;flex-direction:column;align-items:center;line-height:1.3;font-variant-numeric:tabular-nums}
 .market-wr strong{font-size:24px;color:#72e4c5;letter-spacing:.4px}
 .market-wr[data-ready="false"] strong{color:#a6b9cc}
 .market-strip-heading .market-wr small{color:#bed0e2;font-size:12px}
 .track-table .row-wr{display:block;color:#f1cf8b;font-size:11px;margin-top:3px}
 @media(max-width:700px){#market-dashboard .market-strip-heading{grid-template-columns:1fr auto}
 .market-wr{grid-row:2;grid-column:1/-1;flex-direction:row;justify-content:center;gap:10px;background:#0e1928;border-radius:7px;padding:6px}
 .market-wr strong{font-size:19px}}
 </style></head>`)
 .replace('Tracking Lokal V6','V8')
 .replace('<head>',online?'<head><style>main:not(.ready71)>:not(header):not(#sync71){display:none!important}</style>':'<head>')
 .replace("syncBox.innerHTML=", "syncBox.id='sync71';syncBox.innerHTML=")
 .replace("renderEngine();setNote(", "renderEngine();document.querySelector('main').classList.add('ready71');setNote(")
 .replace("if(!serverReady){", "if(!serverReady){document.querySelector('main').classList.remove('ready71');")
 .replace("sync(true);setInterval", "sync(false).then(()=>sync(true));setInterval")
 .replace('V7 &nbsp; /','V8 &nbsp; /')
 .replace('V7 · Audit tiga pasaran','V8 · Audit tiga pasaran')
 .replace('Target holdout','Putaran uji')
 .replace('Audit V6 — 5 komponen','Audit V6 · data awal')
 .replace('Lihat 37 metode per pasaran','Lihat 35 rumus dan 2 gabungan')
 .replace('Ekspor semua arsip','Ekspor terbaru dulu')
 .replace('...archive.map(x=>[x.m,x.i,x.d,x.v])','...Object.keys(seed).flatMap(m=>archive.filter(x=>x.m===m).reverse().map(x=>[x.m,x.i,x.d,x.v]))')
 .replace('...h.map(x=>[m,x.i,x.date,x.actual','...h.slice().reverse().map(x=>[m,x.i,x.date||archive.find(v=>v.m===m&&v.i===x.i)?.d||"",x.actual')
 .replace('Belum ada Auto Collector, database bersama, atau WR prospektif.',online?'Server memeriksa sumber selama layanan aktif.':'Data lokal disimpan di perangkat ini.')
 .replace('Simulasi berdasarkan arsip dan bobot validasi terkunci. Hasil terbaru di sini adalah snapshot arsip, bukan hasil live. Input manual disimpan hanya di browser perangkat ini.',online?'Menggunakan hasil tersimpan dan bobot V6.':'Simulasi lokal dengan bobot V6.')
 .replace("document.querySelector('main').prepend(syncBox)","document.querySelector('header').after(syncBox)")
 .replace("if(sync)sync.after(section);else main.prepend(section)","main.append(section)")
 .replace("document.querySelector('header').after(syncBox)","document.getElementById('dates71').after(syncBox)")
 .replace("saved=JSON.parse(localStorage.getItem('paito-local-v1')||'{}')",online?"saved={}":"saved=JSON.parse(localStorage.getItem('paito-local-v1')||'{}')")
 .replace("for(const x of form.elements)x.disabled=false","for(const x of form.elements)x.disabled=true")
 .replace("const setNote=x=>","for(const x of form.elements)x.disabled=true;const setNote=x=>")
 .replace("new Date().toLocaleString('id-ID')","(s.checkedAt?new Date(s.checkedAt).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB':'pemeriksaan awal')")
 .replace('Database server tersambung · ','Pemeriksaan sumber · ')
 .replace('WR hanya snapshot yang dicatat sebelum tanggal target; bukan jaminan hasil undian. Tanggal collector mengikuti anchor kalender seri komunitas.','Pemeriksaan tiap 2 menit saat server aktif. Hasil baru membutuhkan dua sumber yang cocok. Status 4 pilihan hanya memakai catatan sebelum tanggal target.')
 .replace("p.append(note);box.append(p)","p.append(note);if(!v.prize6){const last=entryRows(market).at(-1);p.append(' · Arsip 4D '+last.date+' · '+last.result)}box.append(p)")
 .replace("const update=()=>{","const update=()=>{").replace('TRACKING LOKAL · V6 · 16 DESEMBER 2026',online?'V8 · SERVER':'V8 · LOKAL')
 .replace('V6 · Audit historis &amp; arsip tiga pasaran','V8 · Audit tiga pasaran · Mesin utama V6')
 .replace("fetch('/api/state',{cache:'no-store'})",'Promise.reject()')
 .replace('Mesin 37 metode','35 rumus + 2 gabungan')
 .replace(/<div class="note">.*?<\/div>/,box+'<div class="note">'+(online?'Periksa status sinkronisasi di atas. ':'Salinan lokal tanpa sinkronisasi server. Sydney hingga 18 Desember 2026, Hongkong dan Singapore hingga 17 Desember 2026 jika belum ada tambahan lokal. ')+'Simulasi historis tidak menjamin hasil berikutnya.</div>')
 .replace("function renderEngine(){","function renderEngine(){window.refreshAudit?.();")
 .replace("saved=s.records;","saved=s.records;marketSnapshotCache=s.snapshots;window.auditQuality8=s.quality;")
 .replace("WR prospektif: ","Kecocokan 4 pilihan: ")
 .replace('</body>','<script>(()=>{'+auditSource+';'+[accuracy8,checkMethods8,validatePick8].map(f=>f.toString()).join(';')+';'+auditSeries.toString()+';'+evaluate.toString()+';'+refreshArchive.toString()+';('+panel.toString()+')()})()</script></body>');
}

if(process.argv.includes('--portable')){
 fs.writeFileSync('MASTER-PAITO-V8.html',upgrade(html.replace("function entryRows(m)",'if(!saved.Hongkong?.length)saved.Hongkong=[{"date":"2026-12-16","result":"6695"},{"date":"2026-12-17","result":"8148"}];if(!saved.Sydney?.length)saved.Sydney=[{"date":"2026-12-17","result":"2067"},{"date":"2026-12-18","result":"2769"}];if(!saved.Singapore?.length)saved.Singapore=[{"date":"2026-12-17","result":"3060"}];function entryRows(m)').replace("fetch('/api/state',{cache:'no-store'})","Promise.reject()"),false));process.exit(0)
}
if(process.argv.includes('--self-test')){
 assert.throws(()=>verifyRows8('Sydney','2026-12-17',[{date:'2026-12-18',result:'1111'}],'2026-12-17'));
 assert.throws(()=>verifyRows8('Hongkong','2026-12-16',[{date:'2026-12-17',result:'123'}],'2026-12-18'));
 assert.throws(()=>verifyRows8('Singapore','2026-12-17',[{date:'2026-12-18',result:'0000'}],'2026-12-18'));
 assert.throws(()=>consensus([{url:'https://a.test',rows:[]},{url:'https://www.a.test/x',rows:[]}]));
 const ref=new Map([['2026-12-17',{prev:'6695',actual:'8148'}]]);
 const entry={eligible:true,created_at:'2026-12-16T16:59:59Z',target:'2026-12-17',actual:'8148',hit:false,package:{base:'6695',bbfs:'21609',main:'2',reserve:'1',head:'6',tail:'0'}};
 assert.equal(validSnapshot8(entry,ref),true);
 assert.equal(validSnapshot8({...entry,created_at:'2026-12-16T17:00:00Z'},ref),false);
 assert.equal(validSnapshot8({...entry,actual:'0000'},ref),false);
 assert.equal(validSnapshot8({...entry,hit:true},ref),false);
 assert.throws(()=>validatePick8('11111'));
 assert.throws(()=>checkMethods8([]));
 assert(Math.abs(accuracy8(3,5,.5).raw-.5)<1e-10);
 assert(Math.abs(accuracy8(0,10,.1).hi-.27753279986)<1e-9);
 const demo=Array.from({length:25},(_,i)=>({date:'2026-11-'+String(i+1).padStart(2,'0'),result:String(i).padStart(4,'0')}));
 const logs=demo.slice(1).map((r,i)=>({market:'Sydney',target:r.date,package:{base:demo[i].result},actual:r.result,created_at:r.date+'T05:00:00Z'}));
 assert.equal(recordedRows('Sydney',demo,[]).length,0);
 assert.equal(recordedRows('Sydney',demo,logs.slice(-2)).length,2);
 assert.equal(recordedRows('Sydney',demo,[{...logs[0],created_at:'2026-11-03T00:00:00+07:00'}]).length,0);
 assert.equal(recordedRows('Hongkong',demo,logs).length,0);
 const full=recordedRows('Sydney',demo,logs);
 assert.equal(full.length,19);
 assert.equal(full[0].s.package.base,'0023');
 assert.equal(full.at(-1).s.package.base,'0005');
 const page='<tr><td>16/12/2026</td><td>Rabu</td><td>8384</td></tr><tr><td>15 Desember 2026</td><td>Selasa</td><td>6850</td></tr><tr><td>17-12-2026</td><td>SYDNEY-2550</td><td>2067</td></tr>';
 const f=datedFeed(page,seed.Sydney.rows,'Sydney','2026-12-17');
 assert.equal(f[0].result,'2067');
 assert.equal(datedFeed(page,seed.Sydney.rows,'Sydney','2026-12-16').length,0);
 assert.throws(()=>consensus([{rows:f},{error:'down'}]));
 assert.equal(consensus([{url:'https://a.test',rows:f},{url:'https://b.test',rows:f},{error:'down'}])[0].urls.length,2);
 assert.throws(()=>consensus([{url:'https://a.test',rows:f},{url:'https://b.test',rows:[{...f[0],result:'0000'}]}]));
 assert.equal(nextDate('Singapore','2026-12-17'),'2026-12-19');
 for(const [m,c] of Object.entries(seed)){
  const series=auditSeries(c.rows,c.width,c.cut,auditCalc);
  assert.equal(series.history.length,c.rows.length-c.cut);
  assert.equal(series.methods.length,35);
  assert.equal(series.picks[0],packet(m,c.rows).bbfs);
  for(const pos of [0,50,series.history.length-1]){
   const before=c.rows.slice(0,c.cut+pos);
   assert.equal(series.history[pos].picks[0],calculate(before,c.width,c.cut).bbfs);
   assert.deepEqual(series.history[pos].picks,auditSeries(before,c.width,c.cut,auditCalc).picks);
  }
  const altered=c.rows.map((x,i)=>i>=c.cut+50?{...x,result:'0000'}:x);
  const changed=auditSeries(altered.slice(0,c.cut+51),c.width,c.cut,auditCalc);
  assert.deepEqual(changed.history.map(x=>x.picks),series.history.slice(0,51).map(x=>x.picks));
  assert.deepEqual(changed.history[50].samples.map(x=>x?.p),series.history[50].samples.map(x=>x?.p));
  assert.throws(()=>checkMethods8(series.methods.map((x,i)=>i?x:[x[0],'33',0])));
  for(const r of series.history)for(const v of r.samples)if(v)assert.equal(v.hit,Math.max(v.head,v.tail));
  console.log(m,series.history.length,'audit OK');
 }
 const hk=merge('Hongkong',[{date:'2026-12-16',result:'6695'},{date:'2026-12-17',result:'8148'}]);
 const test=auditSeries(hk,7,seed.Hongkong.cut,auditCalc);
 assert.equal(test.picks[0],'12840');
 assert.equal(pair8('8','2'),'8/2');
 assert.equal(pair8('0','7'),'0/7');
 assert.deepEqual(evaluate('12840','0012').slice(7),[true,true,true]);
 assert.deepEqual([7,8,9].map(i=>test.history.filter(x=>evaluate(x.picks[0],x.actual)[i]).length),[67,80,16]);
 assert.equal(parity8(test.picks[0][2]),'Genap');
 assert.equal(parity8('0'),'Genap');
 assert.equal(parity8('9'),'Ganjil');
 assert.equal(parity8(null),'—');
 assert.equal(evaluate('12840','0018')[6],false);
 assert.equal(evaluate('12840','0049')[6],true);
 console.log('HK kepala genap/ganjil cocok',test.history.filter(x=>evaluate(x.picks[0],x.actual)[6]).length,'/377');
 assert.deepEqual([0,1,2,3,4,5].map(i=>test.history.filter(x=>evaluate(x.picks[0],x.actual)[i]).length),[82,24,43,94,3,9]);
 assert.throws(()=>merge('Hongkong',[{date:'2026-12-17',result:'8148'}]));
 console.log('HK 377 OK');
}
if(process.argv.includes('--self-test')){const expected={Hongkong:'21074',Sydney:'89206',Singapore:'05194'};for(const m of Object.keys(seed)){const cfg=seed[m],rows=merge(m,[]),p=packet(m,rows);assert.equal(p.bbfs,expected[m]);assert.equal(p.detail.length,37);const grid=Array.from({length:rows.at(-1).w+1},()=>Array(cfg.width).fill(null));for(const r of rows)grid[r.w][r.c]=r.result;const pos=nextPos(rows.at(-1),cfg.width);if(!grid[pos.w])grid[pos.w]=Array(cfg.width).fill(null);grid[pos.w][pos.c]='0123';const d=nextDate(m,rows.at(-1).date);assert.deepEqual(aligned(m,rows,grid,cfg.width,d),[{date:d,result:'0123'}]);assert.deepEqual(matchSources([{date:d,result:'0123'}],[{date:d,result:'0123'}]),[{date:d,result:'0123'}]);assert.throws(()=>matchSources([{date:d,result:'0123'}],[{date:d,result:'9876'}]));console.log(m,'BBFS',p.bbfs,'anchor OK');}const g='<table id="drawing-table"><tr>'+Array(28).fill('<td class="asu">1</td>').join('')+'</tr><tr>'+Array(28).fill('<td class="asu">2</td>').join('')+'</tr></table>';assert.equal(parseGrid(g,7)[1][6],'2222');const many='<table id="drawing-table"><tr>'+Array(28).fill('<td class="asu">1</td>').join('')+'</tr><tr>'+Array(112).fill('<td class="asu">2</td>').join('')+'</tr></table>';const parsed=parseGrid(many,7);assert.equal(parsed.length,5);assert.equal(parsed[4][6],'2222');console.log('SELF TEST OK (no real DB/network)');process.exit(0)}
if(!process.env.DATABASE_URL)throw Error('Set DATABASE_URL di Render, jangan commit kredensial');
const {Pool}=require('pg');const pool=new Pool({connectionString:process.env.DATABASE_URL,max:4,connectionTimeoutMillis:4000,idleTimeoutMillis:30000});
let lastAttempt=0,running=null,status={};
async function init(){await pool.query(`CREATE TABLE IF NOT EXISTS paito_records(market text NOT NULL,date date NOT NULL,result char(4) NOT NULL CHECK(result ~ '^[0-9]{4}$'),sources jsonb NOT NULL,created_at timestamptz DEFAULT now(),PRIMARY KEY(market,date));CREATE TABLE IF NOT EXISTS paito_snapshots(market text NOT NULL,target date NOT NULL,package jsonb NOT NULL,created_at timestamptz DEFAULT now(),eligible boolean NOT NULL,actual char(4),hit boolean,PRIMARY KEY(market,target));`);for(const m of Object.keys(seed)){const rows=merge(m,await records(pool,m));await saveSnapshot(pool,m,rows)}}
async function records(db,m){return (await db.query("SELECT to_char(date,'YYYY-MM-DD') AS date,result FROM paito_records WHERE market=$1 ORDER BY date",[m])).rows}
async function saveSnapshot(db,m,rows){const p=packet(m,rows);await db.query(`INSERT INTO paito_snapshots(market,target,package,eligible) VALUES($1,$2,$3, (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date < $2::date) ON CONFLICT DO NOTHING`,[m,p.target,JSON.stringify(p)]);}
async function updateMarket(m){const cfg=seed[m],before=await records(pool,m),rows=merge(m,before);const {matched,count,pending}=await collect(m,rows,cfg.width);if(!matched.length){status[m]={state:count+' sumber terbaca · '+(pending?'menunggu konfirmasi kedua':'belum ada tambahan'),checked:new Date().toISOString(),last:rows.at(-1).date};console.info('Collector '+m+': belum ada hasil baru yang cocok, terakhir '+rows.at(-1).date+' '+rows.at(-1).result);return}const db=await pool.connect();try{await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[m]);const current=await records(db,m);if(JSON.stringify(current)!==JSON.stringify(before))throw Error('Data berubah; ulang pada pemeriksaan berikutnya');for(const x of matched){const last=rows.at(-1);if(x.date!==nextDate(m,last.date))throw Error('Tanggal tidak berurutan');await db.query('INSERT INTO paito_records(market,date,result,sources) VALUES($1,$2,$3,$4)',[m,x.date,x.result,JSON.stringify(x.urls)]);const old=(await db.query('SELECT package,eligible FROM paito_snapshots WHERE market=$1 AND target=$2',[m,x.date])).rows[0];if(old)await db.query('UPDATE paito_snapshots SET actual=$3,hit=$4 WHERE market=$1 AND target=$2 AND actual IS NULL',[m,x.date,x.result,old.eligible?score(old.package,x.result):null]);rows.push({...nextPos(last,cfg.width),date:x.date,result:x.result});await saveSnapshot(db,m,rows)}await db.query('COMMIT');status[m]={state:'hasil cocok di minimal dua sumber',checked:new Date().toISOString(),last:rows.at(-1).date,added:matched.length};console.info('Collector '+m+': tersimpan '+matched.length+' hasil tervalidasi, terakhir '+rows.at(-1).date+' '+rows.at(-1).result)}catch(e){await db.query('ROLLBACK');throw e}finally{db.release()}}
async function refresh(){if(running)return running;if(Date.now()-lastAttempt<120000)return;lastAttempt=Date.now();running=(async()=>{await Promise.all(Object.keys(seed).map(async m=>{try{await updateMarket(m)}catch(e){status[m]={state:'ditahan: '+String(e.message).slice(0,180),checked:new Date().toISOString()};console.warn('Collector '+m+' ditahan: '+String(e.message).slice(0,200));}}))})().finally(()=>{running=null});return running}
function host8(url){
 const u=new URL(url);
 if(u.protocol!=='https:')throw Error('Protokol sumber tidak valid');
 return u.hostname.toLowerCase().replace(/^www\./,'');
}
function verifyRows8(m,last,items,today){
 let prev=last;
 for(const x of items){
  if(typeof x.result!=='string'||!/^\d{4}$/.test(x.result)||x.date!==nextDate(m,prev)||x.date>today)throw Error('Urutan database tidak valid · '+m);
  prev=x.date;
 }
}
async function retry8(url){
 try{return await fetchHTML(url)}
 catch(e){
  if(!['TimeoutError','AbortError'].includes(e.name)&&e.message!=='fetch failed'&&!/^HTTP (502|503|504)$/.test(e.message))throw e;
  await new Promise(done=>setTimeout(done,650));
  return fetchHTML(url);
 }
}
function validSnapshot8(s,rowsByDate){
 const p=s.package;
 if(!p||!s.eligible||!s.created_at||!Number.isFinite(Date.parse(s.created_at)))return false;
 if(new Date(s.created_at).getTime()>=Date.parse(s.target+'T00:00:00+07:00'))return false;
 if(!rowsByDate.has(s.target))return false;
 const {prev,actual}=rowsByDate.get(s.target);
 if(prev!==p.base||actual!==s.actual||!/^\d{5}$/.test(p.bbfs)||new Set(p.bbfs).size!==5)return false;
 if([p.main,p.reserve,p.head,p.tail].join('')!==p.bbfs.slice(0,4))return false;
 return actual===null?s.hit===null:s.hit===score(p,actual);
}
async function state(){
 const db=await pool.connect();
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const all={},quality={},lookup={},wr=[];
  for(const m of Object.keys(seed)){
   const items=await records(db,m),rows=merge(m,items);
   all[m]=items;
   const refs=new Map();
   for(let i=seed[m].rows.length-1;i<rows.length;i++)refs.set(nextDate(m,rows[i].date),{prev:rows[i].result,actual:rows[i+1]?.result??null});
   lookup[m]=refs;
   const source=(await db.query('SELECT sources FROM paito_records WHERE market=$1 ORDER BY date DESC LIMIT 1',[m])).rows[0];
   let hosts=[];
   try{hosts=[...new Set((source?.sources||[]).map(host8))]}catch{}
   quality[m]={hosts,excluded:0,checked:items.length};
  }
  const snapshots=(await db.query("SELECT market,to_char(target,'YYYY-MM-DD') AS target,package,created_at,eligible,actual,hit FROM paito_snapshots ORDER BY target DESC")).rows;
  await db.query('COMMIT');
  for(const s of snapshots){
   if(!s.eligible)continue;
   if(!lookup[s.market]||!validSnapshot8(s,lookup[s.market])){
    s.eligible=false;s.hit=null;
    if(quality[s.market])quality[s.market].excluded++;
   }
  }
  for(const market of Object.keys(seed)){
   const valid=snapshots.filter(s=>s.market===market&&s.eligible&&s.hit!==null);
   if(valid.length)wr.push({market,total:valid.length,hits:valid.filter(s=>s.hit).length});
  }
  return {ok:true,records:all,snapshots,wr,quality,collector:status,running:!!running,checkedAt:lastAttempt?new Date(lastAttempt).toISOString():null};
 }catch(e){await db.query('ROLLBACK');throw e}finally{db.release()}
}
const inject=`<script>
(()=>{let syncBox=document.createElement('section');syncBox.innerHTML='<h2>Sinkronisasi server</h2><p id="sync-note" class="muted">Menghubungkan database…</p><div id="sync-summary"></div><button id="sync-now">Periksa result baru</button><p class="muted">WR hanya snapshot yang dicatat sebelum tanggal target; bukan jaminan hasil undian. Tanggal collector mengikuti anchor kalender seri komunitas.</p>';document.querySelector('main').prepend(syncBox);let inFlight=false,serverReady=false;const form=document.getElementById('entry-form');const setNote=x=>document.getElementById('sync-note').textContent=x;async function sync(trigger){if(inFlight)return;inFlight=true;try{const r=await fetch('/api/state'+(trigger?'?refresh=1':''),{cache:'no-store',signal:AbortSignal.timeout(50000)});if(!r.ok)throw Error('HTTP '+r.status);const s=await r.json();if(!s.ok)throw Error('DB unavailable');saved=s.records;serverReady=true;for(const x of form.elements)x.disabled=true;document.getElementById('entry-status').textContent='Mode server: input lokal dinonaktifkan; hanya hasil dua sumber yang ditambahkan.';renderEngine();setNote('Database server tersambung · '+new Date().toLocaleString('id-ID')+(s.running?' · collector berjalan':''));const dest=document.getElementById('sync-summary');dest.replaceChildren();for(const [m,v] of Object.entries(s.records)){const p=document.createElement('p'),w=s.wr.find(x=>x.market===m);p.textContent=m+' · '+(v.at(-1)?.date||seed[m].rows.at(-1).date)+' · '+(s.collector[m]?.state||'belum diperiksa')+' · WR prospektif: '+(w?w.hits+'/'+w.total+' ('+(100*w.hits/w.total).toFixed(1)+'%)':'belum ada sampel');dest.append(p)}}catch(e){setNote('Sinkronisasi gagal: '+e.message+'. Tampilan terakhir tidak dianggap data baru.');if(!serverReady){for(const x of form.elements)x.disabled=false}}finally{inFlight=false}}document.getElementById('sync-now').onclick=()=>sync(true);sync(true);setInterval(()=>{if(document.visibilityState==='visible')sync(true)},120000);})();
</script>`;
const ballPanel="<script>\n(()=>{const section=document.createElement('section');section.id='live-ball-reader';section.innerHTML='<h2>Result bola Live Draw (6D → 4D)</h2><p class=\"muted\">Hadiah 1st Prize dibaca kiri → kanan, empat digit terakhir menjadi result 4D. Ini tampilan referensi; database hanya menerima hasil yang lolos verifikasi dua sumber.</p><div id=\"live-ball-status\"></div>';const main=document.querySelector('main');const sync=document.querySelector('#sync-note')?.closest('section');if(sync)sync.after(section);else main.prepend(section);\nasync function show(){try{const resp=await fetch('/api/live-balls',{cache:'no-store'});if(!resp.ok)throw Error('HTTP '+resp.status);const payload=await resp.json();const box=document.getElementById('live-ball-status');box.replaceChildren();for(const [market,v] of Object.entries(payload.sources||{})){const p=document.createElement('p'),b=document.createElement('strong');b.textContent=market+' · ';p.append(b);const note=document.createElement('span');note.textContent=v.prize6?(v.date+' · Bola '+v.prize6+' → 4D '+v.result4+' · '+v.state):(v.state+': '+(v.reason||'belum ada data'));p.append(note);box.append(p)}}catch(e){document.getElementById('live-ball-status').textContent='Belum bisa memeriksa sumber bola: '+e.message}}\nshow();setInterval(()=>{if(document.visibilityState==='visible')show()},120000);\n})();\n</script>";
const page=upgrade(html.replace('</body>',inject+ballPanel+'</body>'),true);
function json(res,code,obj){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(obj))}
async function serve(req,res){try{const u=new URL(req.url,'http://localhost');if(req.method!=='GET')return json(res,405,{error:'read only'});if(u.pathname==='/healthz'){await pool.query('SELECT 1');return json(res,200,{ok:true})}if(u.pathname==='/api/live-balls')return json(res,200,{ok:true,sources:liveBallState});if(u.pathname==='/api/state'){if(u.searchParams.get('refresh')==='1')await refresh();return json(res,200,await state())}if(u.pathname==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});return res.end(page)}return json(res,404,{error:'not found'})}catch(e){console.error('request error',e.code||e.name);return json(res,503,{ok:false,error:'Database atau layanan belum tersedia'})}}


const LIVE_SITES={Hongkong:'https://hongkongpools.com/',Sydney:'https://www.sydneypoolstoday.com/'};
const liveBallState={Hongkong:{state:'belum diperiksa'},Sydney:{state:'belum diperiksa'}};
// Each digit is encoded in the source filename, e.g. biru_7.jpg means digit 7.
// Never interpret prizes other than the first six balls of 1st Prize.
function digitFromBallImg(tag){
 const src=(tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i)||[])[1]||'';
 const alt=(tag.match(/\balt\s*=\s*["']([^"']+)["']/i)||[])[1]||'';
 const pathPart=src.split(/[?#]/)[0].split('/').at(-1)||'';
 const file=pathPart.match(/(?:^|[_-])([0-9])\.(?:png|gif|jpe?g|webp)$/i);
 if(file && /(?:bola|ball|biru|digit|number|angka)/i.test(src))return file[1];
 const altNumber=alt.match(/^(?:bola\s*|ball\s*)?([0-9])$/i);
 if(altNumber)return altNumber[1];
 return null;
}
function parseLivePrizeBalls(body){
 const plain=x=>x.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ').trim();
 if(/ACCESS\s+RESTRICTED|access to this domain address is denied/i.test(plain(body).slice(0,2000)))throw Error('akses dibatasi menurut wilayah');
 const first=body.search(/1st(?:\s|&nbsp;|<[^>]+>)*prize/i);
 if(first<0)throw Error('label 1st Prize tidak ditemukan');
 const next=body.slice(first+9).search(/2nd(?:\s|&nbsp;|<[^>]+>)*prize/i);
 const chunk=body.slice(first,next<0?first+2200:Math.min(first+9+next,first+3500));
 const digitCandidates=[...chunk.matchAll(/<img\b[^>]*>/gi)].map(m=>digitFromBallImg(m[0]));
 let six=null,method='image filenames';
 if(digitCandidates.length===6 && digitCandidates.every(x=>x!==null))six=digitCandidates.join('');
 if(!six){
  const text=plain(chunk);
  const match=text.match(/1st\s*Prize\s*([0-9](?:\s+[0-9]){5})(?![0-9])/i);
  if(match){six=match[1].replace(/\s+/g,'');method='visible prize text'}
 }
 if(!six || !/^\d{6}$/.test(six))throw Error('enam digit 1st Prize tidak terbaca utuh');
 const header=plain(body.slice(Math.max(0,first-5000),first));
 const dateMatches=[...header.matchAll(/(?:(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s*,?\s*)?(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(20\d{2})/gi)];
 if(!dateMatches.length)throw Error('tanggal undian tidak terbaca; angka tidak dipakai');
 const d=dateMatches.at(-1);
 const mm=['january','february','march','april','may','june','july','august','september','october','november','december'].indexOf(d[1].toLowerCase())+1;
 const date=d[3]+'-'+String(mm).padStart(2,'0')+'-'+d[2].padStart(2,'0');
 if(date>dateNow())throw Error('tanggal sumber di masa depan; result ditahan');
 return {date,prize6:six,result4:six.slice(-4),readMethod:method};
}
async function checkReferenceFeeds(){
 for(const [market,url] of Object.entries(LIVE_SITES)){
  try{
   const r=await fetch(url,{signal:AbortSignal.timeout(10000),headers:{Accept:'text/html','User-Agent':'Mozilla/5.0'}});
   if(r.status===403){throw Error('HTTP 403: situs menolak akses server')}
   if(!r.ok)throw Error('HTTP '+r.status);
   if(!(r.headers.get('content-type')||'').includes('html'))throw Error('bukan halaman HTML');
   let parts=[],bytes=0;
   for await(const ch of r.body){bytes+=ch.length;if(bytes>1800000)throw Error('halaman lebih dari 1,8 MB');parts.push(Buffer.from(ch))}
   const val=parseLivePrizeBalls(Buffer.concat(parts).toString('utf8'));
   liveBallState[market]={state:'terbaca (belum diverifikasi silang)',...val,source:url,checked:new Date().toISOString()};
   console.info('Bola '+market+' '+val.date+' 6D='+val.prize6+' 4D='+val.result4+' dari '+val.readMethod+' (tidak ditulis ke database)');
  }catch(e){
   liveBallState[market]={state:'ditahan',reason:String(e.message||e).slice(0,125),source:url,checked:new Date().toISOString()};
   console.warn('Bola '+market+' ditahan: '+liveBallState[market].reason);
  }
 }
}


init().then(()=>{http.createServer(serve).listen(Number(process.env.PORT||10000),'0.0.0.0',()=>{
  console.log('Paito server ready');
  checkReferenceFeeds().catch(e=>console.warn('Pemeriksaan referensi:',String(e.message||e)));
  // Run once at startup, then while this free-tier instance is awake.
  // Safety checks and two-source verification remain mandatory.
  refresh().catch(e=>console.warn('Collector startup gagal:',String(e.message||e).slice(0,200)));
  const collectorTimer=setInterval(()=>{refresh().catch(e=>console.warn('Collector timer gagal:',String(e.message||e).slice(0,200)));checkReferenceFeeds().catch(e=>console.warn('Ball reader:',String(e.message||e).slice(0,160)))},2*60*1000);
  collectorTimer.unref();
});}).catch(e=>{console.error('Startup failed',e.code||e.name);process.exit(1)});
