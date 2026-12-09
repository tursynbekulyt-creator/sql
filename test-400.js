
const url = 'http://localhost:' + (process.env.PORT || 3000) + '/api/movies';
async function test() {
  const started = Date.now();
  const requests = Array.from({length:400}, async () => {
    try {
      const response = await fetch(url,{signal:AbortSignal.timeout(15000)});
      return response.ok;
    } catch { return false; }
  });
  const results = await Promise.all(requests);
  const success = results.filter(Boolean).length;
  console.log(`400 сұраныс нәтижесі: ${success} сәтті, ${400-success} қате.`);
  console.log(`Орындалу уақыты: ${Date.now()-started} мс.`);
  console.log('Ескерту: нақты 400 қатар пайдаланушыға қызмет көрсету үшін хостингте жүктеме тесті қажет.');
}
test();
