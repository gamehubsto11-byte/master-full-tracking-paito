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
const dateNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Phnom_Penh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function nextDate(m,date){const d=new Date(date+'T12:00:00Z');do{d.setUTCDate(d.getUTCDate()+1)}while(m==='Singapore'&&[2,5].includes(d.getUTCDay()));return d.toISOString().slice(0,10)}
function nextPos(r,width){return {w:r.w+Number(r.c===width-1),c:(r.c+1)%width}}
function expectedCol(m,date){const d=new Date(date+'T12:00:00Z').getUTCDay();return m==='Singapore'?[1,3,4,6,0].indexOf(d):(d+6)%7}
// Parse only the expected Paito grid, never execute downloaded HTML/scripts.
function parseGrid(src,width){const t=src.match(/<table\b[^>]*\bid\s*=\s*["']drawing-table["'][^>]*>([\s\S]*?)<\/table>/i);if(!t)throw Error('Tabel drawing-table tidak ditemukan');const grid=[];for(const r of t[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){const cells=[];for(const td of r[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)){const cl=td[1].match(/\bclass\s*=\s*["']([^"']*)["']/i);if(!cl||!cl[1].split(/\s+/).includes('asu'))continue;const v=td[2].replace(/<[^>]*>/g,'').replace(/&nbsp;|&#160;/gi,'').trim();cells.push(v)}if(!cells.length)continue;const block=width*4;if(cells.length%block!==0||cells.length>block*12)throw Error('Lebar tabel berbeda: '+cells.length+' sel angka di baris '+(grid.length+1)+' (blok '+block+')');for(let offset=0;offset<cells.length;offset+=block){const g=[];for(let c=0;c<width;c++){const digits=cells.slice(offset+c*4,offset+c*4+4);g.push(digits.every(v=>/^\d$/.test(v))?digits.join(''):null)}grid.push(g)}}if(grid.length<2)throw Error('Arsip sumber terlalu pendek');return grid}
// Locate a UNIQUE ten-result anchor in the identical weekday columns. Reject gaps,
// conflicts, ambiguous anchors, or future dates. Calendar dates inferred from anchor.
function aligned(m,rows,grid,width,today){const anchor=rows.slice(-10);if(anchor.length!==10)throw Error('Anchor kurang');const last=anchor.at(-1),flat=grid.flat(),hits=[];if(expectedCol(m,last.date)!==last.c)throw Error('Kolom kalender tidak konsisten');for(let i=9;i<flat.length;i++){if(i%width!==last.c)continue;let ok=true;for(const a of anchor){let offset=(last.w-a.w)*width+last.c-a.c;if(i-offset<0||flat[i-offset]!==a.result){ok=false;break}}if(ok)hits.push(i)}if(hits.length!==1)throw Error('Anchor 10 result tidak unik/cocok');let out=[],d=last.date;for(let j=hits[0]+1;j<flat.length&&out.length<30;j++){if(!flat[j]){if(flat.slice(j+1).some(Boolean))throw Error('Sumber memiliki celah setelah anchor');break}d=nextDate(m,d);if(d>today)throw Error('Tanggal hasil melewati hari ini');if(j%width!==expectedCol(m,d))throw Error('Hari sumber tidak konsisten');out.push({date:d,result:flat[j]})}return out}
async function fetchGrid(url,width){const r=await fetch(url,{signal:AbortSignal.timeout(10000),redirect:'error',headers:{'Accept':'text/html','User-Agent':'PaitoArchiveReader/1.0'}});if(!r.ok)throw Error('HTTP '+r.status);if(!(r.headers.get('content-type')||'').includes('html'))throw Error('Bukan HTML');let b=[],n=0;for await(const c of r.body){n+=c.length;if(n>2500000)throw Error('HTML terlalu besar');b.push(Buffer.from(c))}return parseGrid(Buffer.concat(b).toString('utf8'),width)}
function merge(m,records){const cfg=seed[m],rows=cfg.rows.map(r=>({...r}));for(const x of records){const p=rows.at(-1);if(x.date!==nextDate(m,p.date)||!/^\d{4}$/.test(x.result))throw Error('Urutan database tidak valid');rows.push({...nextPos(p,cfg.width),date:x.date,result:x.result})}return rows}
function matchSources(a,b){let out=[];for(let i=0;i<Math.min(a.length,b.length);i++){if(a[i].date!==b[i].date||a[i].result!==b[i].result)throw Error('Dua sumber berbeda — tidak disimpan');out.push(a[i])}return out}
function packet(m,rows){const cfg=seed[m],r=calculate(rows,cfg.width,cfg.cut);return {target:nextDate(m,rows.at(-1).date),base:r.base,main:r.main,reserve:r.reserve,head:r.head,tail:r.tail,bbfs:r.bbfs,pair:r.pair,twin:r.twin,sniper:r.sniper,detail:r.detail}}
function score(p,result){return [...new Set([p.main,p.reserve,p.head,p.tail])].some(d=>result.slice(-2).includes(d))}
// V7 reuses V6's 35 methods. Only training weights are cached across test dates.
const auditSource=script.slice(script.indexOf('function calculate('),script.indexOf('const seed=JSON.parse'))
 .replace('function calculate(rows,width,cut)','function auditCalc(rows,width,cut,frozen)')
 .replace('const weights=methods.map','const weights=frozen||methods.map');
if(!auditSource.includes('weights=frozen'))throw Error('Versi mesin tidak cocok');
const auditCalc=new Function(auditSource+';return auditCalc')();
function auditSeries(rows,width,cut,compute){
 const history=[],recent=[],lift=[],count=[];
 let fixed;
 for(let i=cut;i<=rows.length;i++){
  const v=compute(rows.slice(0,i),width,cut,fixed);
  const methods=v.detail.slice(0,-2);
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
  if(i===rows.length)return {history,picks,methods};
  const y=rows[i].result.slice(-2);
  samples.forEach((s,j)=>{
   if(!s)return;
   s.hit=Number([...s.p].some(d=>y.includes(d)));
   lift[j]=(lift[j]||0)+s.hit-s.expected;count[j]=(count[j]||0)+1;
  });
  recent.push(samples);
  if(recent.length>100)recent.shift().forEach((s,j)=>{if(s){lift[j]-=s.hit-s.expected;count[j]--}});
  history.push({i:i+1,date:rows[i].date||'',actual:rows[i].result,picks,samples});
 }
}
function evaluate(b,r){
 const y=r.slice(-2);
 return [y.includes(b[0]),b[2]===y[0],b[3]===y[1],[...y].every(d=>b.includes(d)),b.slice(0,2)===y,[b[0]+b[1],b[1]+b[0]].includes(y)];
}
function panel(){
 const root=document.getElementById('audit7'),q=id=>root.querySelector('#'+id);
 const names=['V6 berbobot','Setara','Adaptif 100'],metrics=['Tunggal','Kepala','Ekor','BBFS 5','2D tepat','2D bolak-balik'];
 const pct=x=>(100*x).toFixed(2).replace('.',',')+'%';
 const table=(headers,body)=>'<div class="scroll7"><table><thead><tr>'+headers.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+body.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 let key='',data,exportRows;
 function render(){
  const m=q('market7').value,c=seed[m],rows=entryRows(m),last=rows.at(-1);
  const k=m+JSON.stringify(rows.slice(c.cut));
  if(k!==key){data=auditSeries(rows,c.width,c.cut,auditCalc);key=k}
  const n=Number(q('window7').value),h=data.history.slice(-n),N=h.length;
  const locked=marketSnapshotCache.filter(s=>s.market===m&&s.eligible===true&&/^\d{4}$/.test(s.actual)&&/^\d{5}$/.test(s.package?.bbfs)).sort((a,b)=>a.target.localeCompare(b.target));
  const active=marketSnapshotCache.find(s=>s.market===m&&s.target===nextDate(m,last.date)&&s.package?.base===last.result);
  const b=active?.package.bbfs||data.picks[0];
  if(!/^\d{5}$/.test(b))throw Error('Paket tidak valid');
  q('info7').textContent=last.date+'  ·  '+last.result+'  →  '+nextDate(m,last.date)+'  ·  '+(active?.eligible?'Terkunci sebelum tanggal target':active?'Tercatat di luar batas waktu':'Simulasi')+'  ·  '+rows.length+' hasil';
  q('cards7').innerHTML=['Utama','Cadangan','Kepala','Ekor','BBFS','2D BB'].map((l,i)=>'<div><small>'+l+'</small><b>'+[...b.slice(0,4),b,b[0]+b[1]+' / '+b[1]+b[0]][i]+'</b></div>').join('');
  const stats=(a,j)=>metrics.map((_,t)=>a.reduce((s,x)=>s+Number(evaluate(x.picks[j],x.actual)[t]),0));
  const totals=names.map((_,j)=>stats(h,j));
  const base=[.19,.10,.10,.25,.01,.02];
  q('test7').innerHTML=table(['Kategori',...names,'Acak'],metrics.map((l,t)=>[l,...totals.map(a=>pct(a[t]/N)+' <small>('+a[t]+')</small>'),pct(base[t])]));
  q('summary7').textContent=N+' putaran uji dari '+data.history.length+' tersedia. Angka dalam kurung menunjukkan jumlah cocok.';
  q('locked7').textContent=locked.length?'V6 terkunci sebelum tanggal target · '+locked.length+' hasil selesai. '+metrics.map((x,j)=>x+' '+locked.filter(s=>evaluate(s.package.bbfs,s.actual)[j]).length+'/'+locked.length).join(' · '):'Belum ada hasil terkunci yang selesai di data ini.';
  const agg=(a,j)=>{const s=a.map(x=>x.samples[j]).filter(Boolean);if(!s.length)return null;
   const hits=s.reduce((v,x)=>v+x.hit,0),exp=s.reduce((v,x)=>v+x.expected,0)/s.length;
   return {hits,n:s.length,rate:hits/s.length,exp,gap:hits/s.length-exp}};
  const half=Math.floor(N/2),span=Math.min(30,half);
  const pp=g=>(g>0?'+':'')+(g*100).toFixed(1).replace('.',',')+' pp';
  const results=data.methods.map(([name,p],j)=>{
   const a=agg(h,j),u=agg(h.slice(-span),j),v=agg(h.slice(-2*span,-span),j);
   const trend=u&&v&&u.n>=5&&v.n>=5?u.gap-v.gap:null;
   return {name,p,a,trend};
  }).sort((a,b)=>(b.a?.gap??-2)-(a.a?.gap??-2));
  q('methods7').innerHTML=table(['Rumus','Digit kini','Cocok / Uji','Akurasi','Acak','Selisih','Tren'],results.map(({name,p,a,trend})=>[name,p,a?a.hits+' / '+a.n:'—',a?pct(a.rate):'—',a?pct(a.exp):'—',a?pp(a.gap):'—',trend===null?'—':'<span style="color:'+(trend<0?'#ffa99d':'#73dec6')+'">'+pp(trend)+'</span>']));
  q('trend7').textContent='Tren membandingkan selisih dari acak pada dua blok terakhir, masing-masing '+span+' putaran. Minimal 5 sampel per blok. pp = poin persentase.';
  exportRows=[['pasaran','urutan','tanggal','hasil',...names,...metrics],...h.map(x=>[m,x.i,x.date,x.actual,...x.picks,...evaluate(x.picks[0],x.actual).map(Number)])];
 }
 q('market7').onchange=()=>{$('engine-market').value=q('market7').value;$('engine-market').dispatchEvent(new Event('change'));render()};
 q('window7').onchange=render;
 q('csv7').onclick=()=>download('audit-v7-'+q('market7').value+'.csv',exportRows);
 const update=()=>{q('market7').value=$('engine-market').value;render()};
 window.refreshAudit=update;
 $('engine-market').value='Hongkong';
 renderEngine();
 update();
}
function upgrade(source,online){
 const box=`<style>
 #audit7{border-top:3px solid #5dd9bc;margin:18px 0;padding:clamp(12px,2vw,24px);background:linear-gradient(130deg,#132736,#111b29 60%);font-variant-numeric:tabular-nums}
 #audit7 h2{font-size:22px;margin:0}#audit7 h3{margin:18px 0 2px}#audit7 p{margin:5px 0 12px;color:#b6c9db}
 #audit7 .tools7{display:flex;gap:8px;align-items:center;flex-wrap:wrap}#audit7 select,#audit7 button{font-size:14px;padding:9px 12px}
 #cards7{display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin-top:14px}
 #cards7 div{background:#0a1521;border:1px solid #2b4354;border-radius:9px;padding:12px}
 #cards7 b{display:block;color:#80e4cc;font-size:clamp(17px,2vw,23px)}
 #audit7 table{width:100%;min-width:630px}#audit7 td,#audit7 th{text-align:right;white-space:nowrap;padding:9px}
 #audit7 td:first-child,#audit7 th:first-child{text-align:left}#audit7 td:nth-child(2){color:#f7d48d}
 #audit7 .scroll7{overflow:auto;max-height:470px}#audit7 summary{cursor:pointer;font-weight:650;color:#8ae4d0}#audit7 details{margin-top:14px}#locked7{border-left:2px solid #e5bd72;padding-left:12px;margin-top:14px!important}
 @media(max-width:760px){#cards7{grid-template-columns:repeat(3,1fr)}#cards7 div{padding:7px}#audit7 .scroll7{max-width:calc(100vw - 64px)}}
 </style><section id="audit7"><small class="gold">V7 &nbsp; / &nbsp; EVALUASI PER PASARAN</small>
 <h2>Bedah rumus</h2><p id="info7">Memuat hasil…</p>
 <div class="tools7"><select id="market7" aria-label="Pasaran"><option>Hongkong</option><option>Sydney</option><option>Singapore</option></select>
 <select id="window7" aria-label="Periode uji">${[5,7,14,30,100,0].map(n=>'<option value="'+n+'" '+(!n?'selected':'')+'>'+(n?n+' putaran':'Semua putaran uji')+'</option>').join('')}</select><button id="csv7">Unduh CSV ↓</button></div>
 <div id="cards7"></div><h3>Uji historis berurutan</h3><p id="summary7"></p><div id="test7"></div><p id="locked7"></p>
 <details><summary>Periksa 35 rumus dan tren</summary><p id="trend7"></p><div id="methods7"></div></details>
 <details><summary>Cara membaca hasil</summary>
 <p>Kartu mengikuti urutan V6. Tunggal cocok di salah satu dari dua posisi akhir. Kepala dan ekor memakai digit peringkat tiga dan empat sesuai label V6. BBFS harus memuat kedua digit akhir. Status lama di tabel tracking mencakup empat pilihan sekaligus.</p>
 <p>Ketiga metode memakai 35 rumus yang sama. V6 memakai bobot tetap dari data pelatihan. Setara membagi satu poin tiap rumus di antara digitnya. Adaptif menghitung kelebihan kecocokan terhadap acak dari maksimal 100 putaran uji sebelumnya, dibagi jumlah sampel ditambah 30, minimal 20 sampel. Bobot negatif menjadi nol. Jika semua nol, dipakai V6.</p>
 <p>Setiap hasil dinilai setelah pilihan dihitung. Acak mengasumsikan digit independen seragam. Untuk setiap rumus dengan k digit unik, peluang cocok adalah 1 − (1 − k/10)². Rumus kosong dilewati. Selisih kecil atau tren pendek belum membuktikan keunggulan. Model aktif tetap V6.</p>
 <p>Rekap terkunci menggunakan seluruh catatan server yang memenuhi syarat, terpisah dari filter simulasi. CSV berisi urutan lima digit per model dan indikator cocok V6. Tanggal kosong berarti arsip hanya punya urutan. Impor kolom digit sebagai teks agar nol awal terjaga.</p></details></section>`;
 return source.replace('Tracking Lokal V6','V7').replace('TRACKING LOKAL · V6 · 16 DESEMBER 2026',online?'V7 · SERVER':'V7 · LOKAL')
 .replace('V6 · Audit historis &amp; arsip tiga pasaran','V7 · Audit tiga pasaran · Mesin utama V6')
 .replace("fetch('/api/state',{cache:'no-store'})",'Promise.reject()')
 .replace('Mesin 37 metode','35 rumus + 2 gabungan')
 .replace(/<div class="note">.*?<\/div>/,box+'<div class="note">'+(online?'Periksa status sinkronisasi di atas. ':'Salinan lokal tanpa sinkronisasi server. Hongkong dilengkapi 6695 dan 8148 jika belum ada tambahan lokal. ')+'Simulasi historis tidak menjamin hasil berikutnya.</div>')
 .replace("function renderEngine(){","function renderEngine(){window.refreshAudit?.();")
 .replace("saved=s.records;","saved=s.records;marketSnapshotCache=s.snapshots;")
 .replace("WR prospektif: ","Kecocokan 4 pilihan: ")
 .replace('</body>','<script>(()=>{'+auditSource+';'+auditSeries.toString()+';'+evaluate.toString()+';('+panel.toString()+')()})()</script></body>');
}

if(process.argv.includes('--portable')){
 fs.writeFileSync('MASTER-PAITO-V7.html',upgrade(html.replace("function entryRows(m)",'if(!saved.Hongkong?.length)saved.Hongkong=[{"date":"2026-12-16","result":"6695"},{"date":"2026-12-17","result":"8148"}];function entryRows(m)').replace("fetch('/api/state',{cache:'no-store'})","Promise.reject()"),false));process.exit(0)
}
if(process.argv.includes('--self-test')){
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
  console.log(m,series.history.length,'audit OK');
 }
 const hk=merge('Hongkong',[{date:'2026-12-16',result:'6695'},{date:'2026-12-17',result:'8148'}]);
 const test=auditSeries(hk,7,seed.Hongkong.cut,auditCalc);
 assert.equal(test.picks[0],'12840');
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
async function updateMarket(m){const cfg=seed[m],before=await records(pool,m),rows=merge(m,before),urls=SOURCES[m];const grids=await Promise.all(urls.map(async url=>{try{return await fetchGrid(url,cfg.width)}catch(e){throw Error('Sumber '+new URL(url).hostname+': '+String(e.message||e))}}));const a=aligned(m,rows,grids[0],cfg.width,dateNow()),b=aligned(m,rows,grids[1],cfg.width,dateNow());const matched=matchSources(a,b);if(!matched.length){status[m]={state:'belum ada hasil baru yang cocok',checked:new Date().toISOString(),last:rows.at(-1).date};console.info('Collector '+m+': belum ada hasil baru yang cocok, terakhir '+rows.at(-1).date);return}const db=await pool.connect();try{await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[m]);const current=await records(db,m);if(JSON.stringify(current)!==JSON.stringify(before))throw Error('Data berubah; ulang pada pemeriksaan berikutnya');for(const x of matched){const last=rows.at(-1);if(x.date!==nextDate(m,last.date))throw Error('Tanggal tidak berurutan');await db.query('INSERT INTO paito_records(market,date,result,sources) VALUES($1,$2,$3,$4)',[m,x.date,x.result,JSON.stringify(urls)]);const old=(await db.query('SELECT package,eligible FROM paito_snapshots WHERE market=$1 AND target=$2',[m,x.date])).rows[0];if(old)await db.query('UPDATE paito_snapshots SET actual=$3,hit=$4 WHERE market=$1 AND target=$2 AND actual IS NULL',[m,x.date,x.result,old.eligible?score(old.package,x.result):null]);rows.push({...nextPos(last,cfg.width),...x});await saveSnapshot(db,m,rows)}await db.query('COMMIT');status[m]={state:'dua sumber cocok (tanggal berdasarkan anchor)',checked:new Date().toISOString(),last:rows.at(-1).date,added:matched.length};console.info('Collector '+m+': tersimpan '+matched.length+' hasil tervalidasi, terakhir '+rows.at(-1).date)}catch(e){await db.query('ROLLBACK');throw e}finally{db.release()}}
async function refresh(){if(running)return running;if(Date.now()-lastAttempt<600000)return;lastAttempt=Date.now();running=(async()=>{for(const m of Object.keys(seed)){try{await updateMarket(m)}catch(e){status[m]={state:'ditahan: '+String(e.message).slice(0,180),checked:new Date().toISOString()};console.warn('Collector '+m+' ditahan: '+String(e.message).slice(0,200));}}})().finally(()=>{running=null});return running}
async function state(){const all={};for(const m of Object.keys(seed))all[m]=await records(pool,m);const snapshots=(await pool.query("SELECT market,to_char(target,'YYYY-MM-DD') AS target,package,created_at,eligible,actual,hit FROM paito_snapshots ORDER BY target DESC")).rows;const wr=(await pool.query('SELECT market,count(*)::int AS total,count(*) FILTER (WHERE hit)::int AS hits FROM paito_snapshots WHERE eligible AND hit IS NOT NULL GROUP BY market')).rows;return {ok:true,records:all,snapshots,wr,collector:status,running:!!running,checkedAt:lastAttempt?new Date(lastAttempt).toISOString():null}}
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
  const collectorTimer=setInterval(()=>{refresh().catch(e=>console.warn('Collector timer gagal:',String(e.message||e).slice(0,200)));checkReferenceFeeds().catch(e=>console.warn('Ball reader:',String(e.message||e).slice(0,160)))},10*60*1000);
  collectorTimer.unref();
});}).catch(e=>{console.error('Startup failed',e.code||e.name);process.exit(1)});
