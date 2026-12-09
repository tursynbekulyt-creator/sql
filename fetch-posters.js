
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const TOKEN = process.env.TMDB_TOKEN || process.env.TMDB_API_KEY || '';
const ALL = process.argv.includes('--all'); // --all: суреті бар фильмдерді де қайта жүктеу
const pool = new Pool({
  host: process.env.PGHOST || 'localhost', port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'kino_teatr_400', user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD || ''
});
const dir = path.join(__dirname, 'public', 'posters');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function tmdbUrl(p, params) {
  const u = new URL('https://api.themoviedb.org/3' + p);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  if (TOKEN.length < 40) u.searchParams.set('api_key', TOKEN); // ескі v3 кілті
  return u;
}
const tmdbHeaders = () => (TOKEN.length >= 40 ? { Authorization: 'Bearer ' + TOKEN } : {});

async function findPoster(title, year) {
  const clean = title.replace(/[.:!?]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const params of [{ query: clean, year }, { query: clean }, { query: title.split(/[:.]/)[0].trim() }]) {
    for (const language of ['ru-RU', 'en-US']) {
      const r = await fetch(tmdbUrl('/search/movie', { ...params, language }), { headers: tmdbHeaders() });
      if (!r.ok) throw new Error('TMDB жауабы: ' + r.status + ' (токенді тексеріңіз)');
      const hit = (await r.json()).results.find(x => x.poster_path);
      if (hit) return 'https://image.tmdb.org/t/p/w500' + hit.poster_path;
    }
  }
  return null;
}
async function download(url, slug) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Сурет жүктелмеді: ' + r.status);
  const file = path.join(dir, slug + '.jpg');
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  return '/posters/' + slug + '.jpg';
}

(async () => {
  const manualFile = path.join(__dirname, 'posters-manual.json');
  const manual = fs.existsSync(manualFile) ? JSON.parse(fs.readFileSync(manualFile, 'utf8')) : {};
  const { rows } = await pool.query(`SELECT id,title,release_year,poster_slug,poster_url FROM movies
    WHERE now_showing ${ALL ? '' : 'AND poster_url IS NULL'} ORDER BY id`);
  console.log(rows.length + ' фильм өңделеді...');
  let ok = 0, miss = [];
  for (const m of rows) {
    try {
      let url = manual[m.title] || null;
      if (url && url.startsWith('http')) url = await download(url, m.poster_slug);
      else if (!url && TOKEN) {
        const found = await findPoster(m.title, m.release_year);
        if (found) url = await download(found, m.poster_slug);
        await sleep(250);
      }
      if (url) { await pool.query('UPDATE movies SET poster_url=$1 WHERE id=$2', [url, m.id]); ok++; console.log('✓', m.title); }
      else { miss.push(m.title); console.log('— табылмады:', m.title); }
    } catch (e) { miss.push(m.title); console.log('✗', m.title, '→', e.message); if (/TMDB жауабы/.test(e.message)) break; }
  }
  console.log(`\nДайын: ${ok} афиша қойылды.`);
  if (miss.length) console.log('Табылмағандар (posters-manual.json-ға қолмен қосуға болады):\n  ' + miss.join('\n  '));
  if (!TOKEN) console.log('\nTMDB_TOKEN .env файлында жоқ — тек posters-manual.json қолданылды.');
  console.log('\nСурет дерекқоры: TMDB (themoviedb.org). Бұл өнімді TMDB растамаған.');
  await pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
