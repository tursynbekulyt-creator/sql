
const fs = require('node:fs');
const path = require('node:path');
const films = require('./poster-images/films.json');
const local = path.join(__dirname, 'poster-images');
const target = path.join(__dirname, 'public', 'posters');
const online = process.argv.includes('--tmdb');
const norm = s => (s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const delay = ms => new Promise(r => setTimeout(r,ms));
function mime(b) {
  if (b.length > 12 && b[0]===255 && b[1]===216 && b[2]===255) return 'image/jpeg';
  if (b.length > 12 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (b.length > 12 && b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP') return 'image/webp';
  throw Error('JPEG, PNG немесе WEBP суреті қажет');
}
function install(film, bytes) {
  const type=mime(bytes);
  if(bytes.length > 15*1024*1024) throw Error('Сурет 15 МБ-тан үлкен');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="480" height="720" viewBox="0 0 480 720"><rect width="480" height="720" fill="#111"/><image width="480" height="720" preserveAspectRatio="xMidYMid slice" xlink:href="data:${type};base64,${bytes.toString('base64')}"/></svg>`;
  fs.writeFileSync(path.join(target,film.slug+'.svg'),svg);
}
async function tmdb(film, token) {
  const titles=[film.title,...film.aliases];
  for (const q of titles) for(const lang of ['ru-RU','en-US']) {
    const u=new URL('https://api.themoviedb.org/3/search/movie');
    u.searchParams.set('query',q);u.searchParams.set('year',film.year);u.searchParams.set('language',lang);
    const headers={};if(token.length>=40) headers.Authorization='Bearer '+token;else u.searchParams.set('api_key',token);
    const resp=await fetch(u,{headers,signal:AbortSignal.timeout(15000)});
    if(!resp.ok) {const e=Error('TMDB HTTP '+resp.status);if([401,403,429].includes(resp.status))e.stop=true;throw e;}
    const result=await resp.json();
    const matches=(result.results||[]).filter(x=>x.poster_path && String(x.release_date||'').slice(0,4)===String(film.year) && titles.some(t=>[x.title,x.original_title].some(s=>norm(s)===norm(t))));
    if(matches.length===1) {
      const img=await fetch('https://image.tmdb.org/t/p/w500'+matches[0].poster_path,{signal:AbortSignal.timeout(20000)});
      if(!img.ok) throw Error('Сурет HTTP '+img.status);
      return Buffer.from(await img.arrayBuffer());
    }
    await delay(250);
  }
  return null;
}
(async()=>{
  let token='';
  if(online){require('dotenv').config({path:path.join(__dirname,'.env')}); token=process.env.TMDB_TOKEN||process.env.TMDB_API_KEY||'';if(!token)console.log('TMDB_TOKEN жоқ. Тек жергілікті суреттер өңделеді.');}
  const names=fs.readdirSync(local); let added=0, existing=0, missing=[];
  for (const film of films) {
    try {
      const name=names.find(n=>{const ext=path.extname(n).toLowerCase();return ['.jpg','.jpeg','.png','.webp'].includes(ext)&&[film.slug,film.title].includes(path.basename(n,path.extname(n)));});
      if(name){install(film,fs.readFileSync(path.join(local,name)));added++;console.log('✓ '+film.title);continue;}
      if(fs.readFileSync(path.join(target,film.slug+'.svg'),'utf8').includes('data:image/')){existing++;continue;}
      if(token){const bytes=await tmdb(film,token);if(bytes){install(film,bytes);added++;console.log('✓ '+film.title);continue;}}
      missing.push(film.title+' → '+film.slug+'.jpg');
    }catch(e){missing.push(film.title+' → '+film.slug+'.jpg');console.log('! '+film.title+': '+e.message);if(e.stop)token='';}
  }
  console.log(`\nҚосылған: ${added}; бұрын қосылған: ${existing}; табылмаған: ${missing.length}.`);
  if(missing.length)console.log('Қолмен poster-images папкасына салыңыз:\n'+missing.join('\n'));
  console.log('Сайтты жаңартыңыз: Ctrl+F5.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
