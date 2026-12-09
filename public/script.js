// КИНО ТЕАТР: қарапайым таза JavaScript. Деректер PostgreSQL-ден API арқылы келеді.
const state = {
  movies: [], halls: [], showtimes: [], date: localDate(new Date()),
  genre: 'Барлығы', search: '', sort: 'rating', movieFilter: 'all',
  booking: null, selectedSeats: new Set(), occupied: new Set(), snacks: [], cart: {},
  adminToken: sessionStorage.getItem('kino_admin_token') || '',
  user: null, userToken: localStorage.getItem('kino_user_token') || '', country: 'all', authTab: 'login'
};
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const money = number => new Intl.NumberFormat('kk-KZ').format(Number(number)) + ' ₸';
const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const poster = slug => `/posters/${/^[a-z0-9-]+$/.test(slug || '') ? slug : 'default'}.svg`;
function localDate(date) {
  return date.getFullYear() + '-' + String(date.getMonth()+1).padStart(2,'0') + '-' + String(date.getDate()).padStart(2,'0');
}
const nextDate = (date, diff) => { const d = new Date(date+'T12:00:00'); d.setDate(d.getDate()+diff); return localDate(d); };
const longDate = date => new Date(date+'T12:00:00').toLocaleDateString('kk-KZ',{day:'numeric',month:'long',year:'numeric'});
const shortDay = date => new Date(date+'T12:00:00').toLocaleDateString('kk-KZ',{weekday:'short'});
function isPassed(s) { return new Date(`${s.show_date}T${s.show_time}:00`).getTime() <= Date.now(); }
let toastTimer;
function toast(message, error=false) {
  const node = $('#toast'); node.textContent=message; node.classList.toggle('error',error);
  node.classList.add('show'); clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>node.classList.remove('show'),4100);
}
async function api(url, options={}) {
  options={...options,headers:{...(options.headers||{})}};
  if(state.userToken) options.headers['x-user-token']=state.userToken;
  let response;
  try { response=await fetch(url, options); }
  catch (_) { throw new Error('Серверге байланысу мүмкін болмады. npm start іске қосылғанын тексеріңіз.'); }
  let data;
  try { data=await response.json(); } catch (_) { data={error:'Серверден түсініксіз жауап келді.'}; }
  if(!response.ok) throw new Error(data.error || 'Қате шықты.');
  return data;
}
function jsonOptions(data, isAdmin=false) {
  return {method:'POST',headers:{'Content-Type':'application/json',...(isAdmin?{'x-admin-token':state.adminToken}:{})},body:JSON.stringify(data)};
}
function showPage(page) {
  const valid = ['home','movies','sessions','halls','tickets','about','admin','journal','account'];
  if(!valid.includes(page)) page='home';
  $$('.page').forEach(node=>node.classList.toggle('active',node.id===`page-${page}`));
  $$('.nav-link').forEach(node=>node.classList.toggle('active',node.dataset.page===page));
  $('#mainNav').classList.remove('open'); $('#menuBtn').setAttribute('aria-expanded','false');
  if(location.hash !== '#'+page) history.replaceState(null,'','#'+page);
  window.scrollTo({top:0,behavior:'instant'});
  if(page==='sessions') loadSessions();
  if(page==='admin') renderAdmin();
  if(page==='account') renderAccount();
  if(page==='journal') renderJournal();
}
// ───── Жұлдыздар, орын толуы, тақырып ─────
const posterOf = o => o.poster_url || poster(o.poster_slug);
function snackLines(list){return (list||[]).map(x=>`${x.emoji} ${esc(x.name)} × ${x.qty}`).join(', ');}
function starsHtml(value, {movie=null, readonly=false}={}) {
  return `<span class="stars ${readonly?'readonly':''}">` + [1,2,3,4,5].map(n => readonly
    ? `<span class="star ${n<=Math.round(value)?'on':''}">★</span>`
    : `<button type="button" class="star ${n<=Math.round(value)?'on':''}" data-rate="${n}" data-rate-movie="${movie}" aria-label="${n} жұлдыз">★</button>`).join('') + '</span>';
}
function fillHtml(sold, cap) {
  const pct = cap ? Math.round(Number(sold) / cap * 100) : 0;
  const cls = pct >= 80 ? 'high' : pct >= 50 ? 'mid' : 'low';
  return `<div class="fill ${cls}"><div class="fill-top"><span><b>${sold}</b> / ${cap} орын сатылды</span><span>${pct}%</span></div><div class="fill-bar"><i style="width:${pct}%"></i></div></div>`;
}
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('kino_theme', theme); } catch (_) {}
  const b = $('#themeBtn'); if (!b) return;
  b.querySelector('.theme-icon').textContent = theme === 'dark' ? '☀️' : '🌙';
  b.querySelector('.theme-label').textContent = theme === 'dark' ? 'Күн' : 'Түн';
}
function updateUserBtn() {
  const b = $('#userBtn'); if (!b) return;
  b.textContent = state.user ? '👤 ' + state.user.full_name.split(' ')[0] : '👤 Кіру';
}
async function setSession(token, user) {
  state.userToken = token; state.user = user;
  if (token) localStorage.setItem('kino_user_token', token); else localStorage.removeItem('kino_user_token');
  updateUserBtn();
  try { state.movies = await api('/api/movies'); renderMovies(); } catch (_) {}
}
function renderHero() {
  const featured = state.movies.filter(m => m.featured);
  const main = featured[0] || state.movies[0], back = featured[1] || state.movies[1] || main;
  if (main) {
    $('#heroMainImg').src = posterOf(main); $('#heroTitle').textContent = main.title;
    $('#heroMeta').textContent = `${main.votes ? '★ ' + main.avg_rating.toFixed(1) + '  •  ' : ''}${main.age_rating}  •  ${main.genre}`;
  }
  if (back) $('#heroBack').src = posterOf(back);
  $('#statMovies').textContent = state.movies.length;
}
function rateBox(m) {
  return `<div class="rate-box" id="rateBox"><h3>Көрермендер бағасы</h3><div class="rate-summary">${m.votes
    ? `<b>${m.avg_rating.toFixed(1)}</b> ${starsHtml(m.avg_rating,{readonly:true})} <span class="muted">${m.votes} баға</span>`
    : '<span class="muted">Әзірге баға жоқ — алғашқы болыңыз!</span>'}</div>${state.user
    ? `<div><small>Сіздің бағаңыз:</small> ${starsHtml(m.my_score||0,{movie:m.id})}</div>`
    : '<small>Баға қою үшін <button class="text-button" type="button" data-page="account">тіркелгіге кіріңіз →</button></small>'}</div>`;
}
async function rateMovie(movieId, score) {
  try {
    const r = await api(`/api/movies/${movieId}/rate`, jsonOptions({score}));
    const m = state.movies.find(x => x.id === movieId);
    if (m) { m.avg_rating = r.avg_rating; m.votes = r.votes; m.my_score = r.my_score; }
    const box = $('#rateBox'); if (box && m) box.outerHTML = rateBox(m);
    renderMovies(); renderHero();
    if ($('#page-account').classList.contains('active')) renderAccount();
    toast('Бағаңыз сақталды: ' + '★'.repeat(score));
  } catch (e) { toast(e.message, true); }
}
function movieCard(m) {
  return `<article class="movie-card" role="button" tabindex="0" data-open-movie="${m.id}" aria-label="${esc(m.title)} туралы">
     <div class="movie-poster"><img loading="lazy" src="${posterOf(m)}" alt="${esc(m.title)} кино афишасы">
       ${m.featured?'<span class="poster-badge">ТОП ФИЛЬМ</span>':''}
       <span class="poster-rating"><b>★</b> ${m.votes?m.avg_rating.toFixed(1):'жаңа'}</span>
       ${String(m.country).includes('Қазақстан')?'<span class="poster-flag">🇰🇿 KZ</span>':''}</div>
     <div class="movie-info"><h3>${esc(m.title)}</h3><div class="movie-meta"><span>${esc(m.genre)}</span><span>${m.duration} мин</span></div></div>
    </article>`;
}
function renderMovies() {
  $('#homeMovies').innerHTML = state.movies.slice(0,6).map(movieCard).join('') || '<div class="empty-state">Фильмдер әлі жоқ.</div>';
  const genres=['Барлығы',...new Set(state.movies.map(m=>m.genre))];
  $('#genreChips').innerHTML=genres.map(g=>`<button type="button" class="chip ${state.genre===g?'active':''}" data-genre="${esc(g)}">${esc(g)}</button>`).join('');
  let movies=state.movies.filter(m=>(state.genre==='Барлығы'||m.genre===state.genre)&&m.title.toLowerCase().includes(state.search.toLowerCase())
    &&(state.country==='all'||(state.country==='kz'?m.country.includes('Қазақстан'):!m.country.includes('Қазақстан'))));
  if(state.sort==='title') movies.sort((a,b)=>a.title.localeCompare(b.title,'kk'));
  else if(state.sort==='duration') movies.sort((a,b)=>a.duration-b.duration);
  else if(state.sort==='votes') movies.sort((a,b)=>b.votes-a.votes||b.avg_rating-a.avg_rating);
  else movies.sort((a,b)=>b.avg_rating-a.avg_rating||b.votes-a.votes);
  $('#allMovies').innerHTML=movies.map(movieCard).join('') || '<div class="empty-state">Бұл іздеу бойынша фильм табылмады.</div>';
  $('#movieCount').textContent=`${movies.length} фильм табылды`;
  $('#sessionMovie').innerHTML='<option value="all">Барлық фильмдер</option>'+state.movies.map(m=>`<option value="${m.id}">${esc(m.title)}</option>`).join('');
  $('#sessionMovie').value=state.movieFilter;
  renderHero();
}
function renderHalls() {
  $('#hallsGrid').innerHTML = state.halls.map((h,i)=>`<article class="hall-card">
    <div class="hall-card-art"><div class="hall-screen"></div><div class="hall-seats-pattern">${Array.from({length:72},()=>'<i></i>').join('')}</div></div>
    <div class="hall-card-body"><span class="eyebrow">ЗАЛ №${i+1}</span><h3>${esc(h.name)}</h3><p>${esc(h.description)}</p>
    <div class="hall-capacity">${h.capacity} <small>орын</small></div><button class="btn btn-outline btn-block" data-page="sessions">Сеанс таңдау ↗</button></div></article>`).join('');
  $('#hallPreview').innerHTML=Array.from({length:200},()=>'<i></i>').join('');
}
function renderDateTabs() {
  $('#dateTabs').innerHTML=Array.from({length:7},(_,i)=>{
    const date=nextDate(localDate(new Date()),i);
    return `<button type="button" data-date="${date}" class="date-tab ${date===state.date?'active':''}"><span>${i===0?'Бүгін':i===1?'Ертең':esc(shortDay(date))}</span><b>${Number(date.slice(-2))}</b><span>${esc(new Date(date+'T12:00:00').toLocaleDateString('kk-KZ',{month:'short'}))}</span></button>`;
  }).join('');
}
function sessionCard(s) {
  const sold=Number(s.available)===0, passed=isPassed(s);
  return `<article class="session-card"><img loading="lazy" src="${posterOf(s)}" alt="${esc(s.title)}">
    <div class="session-main"><h3>${esc(s.title)}</h3><p>${esc(s.genre)} · ${s.duration} минут</p>
      <div class="session-tags"><span>${esc(s.hall_name)}</span><span>${esc(s.age_rating)}</span><span>${s.capacity} орындық зал</span></div></div>
    <div class="session-time"><strong>${esc(s.show_time)}</strong><small>${longDate(s.show_date)}</small></div>
    <div class="session-action"><strong>${money(s.price)}</strong>${fillHtml(s.sold,s.capacity)}<small>${sold?'Орын қалмады':`${s.available} бос орын қалды`}</small>
    <button class="btn ${sold||passed?'btn-ghost':'btn-primary'}" ${sold||passed?'disabled':''} data-book-showtime="${s.id}">${passed?'Сеанс өтті':sold?'Толып қалды':'Орын таңдау →'}</button></div></article>`;
}
async function loadSessions() {
  renderDateTabs();
  $('#scheduleDateLabel').textContent=longDate(state.date);
  $('#sessionsList').innerHTML='<div class="loading-card">Сеанстар жүктелуде...</div>';
  try {
    state.showtimes=await api('/api/showtimes?date='+encodeURIComponent(state.date));
    renderSessionList();
  } catch(e) { $('#sessionsList').innerHTML=`<div class="error-message">${esc(e.message)}</div>`; }
}
function renderSessionList() {
  const data=state.showtimes.filter(s=>state.movieFilter==='all'||Number(state.movieFilter)===s.movie_id);
  $('#scheduleCounter').textContent=`${data.length} сеанс`;
  $('#sessionsList').innerHTML=data.length?data.map(sessionCard).join(''):'<div class="empty-state">Таңдалған күнге немесе фильмге сеанс жоқ.</div>';
}
async function renderHomeSessions() {
  try {
    let data=await api('/api/showtimes?date='+state.date);
    data=data.filter(s=>!isPassed(s));
    if(!data.length) data=await api('/api/showtimes?date='+nextDate(state.date,1));
    $('#homeSessions').innerHTML=data.slice(0,6).map(s=>`<div class="mini-session"><img src="${posterOf(s)}" alt="${esc(s.title)}">
      <div class="mini-session-content"><h3>${esc(s.title)}</h3><p>${esc(s.hall_name)} · ${s.show_time} · ${s.show_date}</p>
      <div class="mini-session-bottom"><strong>${money(s.price)}</strong><button data-book-showtime="${s.id}">Орын таңдау →</button></div></div></div>`).join('');
  } catch(e) { $('#homeSessions').innerHTML=`<div class="error-message">${esc(e.message)}</div>`; }
}
async function movieDetails(id) {
  const m=state.movies.find(x=>x.id===id);
  if(!m) return toast('Фильм табылмады.',true);
  $('#modalContent').innerHTML=`<div class="modal-movie"><img src="${posterOf(m)}" alt="${esc(m.title)}">
    <div><span class="eyebrow">КИНО ТЕАТР • ФИЛЬМ</span><h2>${esc(m.title)}</h2><div class="info-pills">
      <span>${m.votes?'★ '+m.avg_rating.toFixed(1)+' / 5':'★ баға жоқ'}</span><span>${esc(m.genre)}</span><span>${m.duration} минут</span><span>${esc(m.age_rating)}</span></div>
    <p>${esc(m.description)}</p><p class="muted">${esc(m.country)} • ${m.release_year}</p>${rateBox(m)}<h3>Бүгінгі сеанстар</h3><div id="movieShowtimeBtns" class="movie-showtime-btns">Жүктелуде...</div>
    <button class="btn btn-primary" data-go-movie-sessions="${m.id}">Барлық сеансты көру ↗</button></div></div>`;
  openModal();
  try {
    const data=await api('/api/showtimes?date='+localDate(new Date()));
    const shows=data.filter(s=>s.movie_id===m.id&&!isPassed(s));
    const target=$('#movieShowtimeBtns');
    if(target) target.innerHTML=shows.length?shows.map(s=>`<button data-book-showtime="${s.id}">${esc(s.show_time)} · ${money(s.price)}</button>`).join(''):'<span class="muted">Бүгінгі сеанстар аяқталған. Басқа күнді қараңыз.</span>';
  } catch(e) { const target=$('#movieShowtimeBtns');if(target)target.textContent=e.message; }
}
function openModal() { $('#modal').hidden=false; document.body.style.overflow='hidden'; }
function closeModal() { $('#modal').hidden=true; $('#modalContent').innerHTML='';document.body.style.overflow='';state.booking=null;state.selectedSeats.clear();state.cart={}; }
function seatName(n) { return String.fromCharCode(65+Math.floor((n-1)/20)) + String((n-1)%20+1); }
async function openBooking(id) {
  $('#modalContent').innerHTML='<div class="loading-card">Орындар жүктелуде...</div>';openModal();
  try {
    const [data,snacks]=await Promise.all([api(`/api/showtimes/${id}/seats`),api('/api/snacks').catch(()=>[])]);
    state.snacks=snacks;state.cart={};
    state.booking=data.showtime;state.selectedSeats.clear();state.occupied=new Set(data.occupied);
    if(new Date(`${data.showtime.show_date}T${data.showtime.show_time}:00`) <= new Date()) throw new Error('Бұл сеанс аяқталған.');
    renderBooking();
  } catch(e) { $('#modalContent').innerHTML=`<div class="panel"><p class="error-message">${esc(e.message)}</p><button class="btn btn-primary" data-close-modal>Жабу</button></div>`; }
}
function renderBooking() {
  const s=state.booking;
  $('#modalContent').innerHTML=`<div class="booking-header"><span class="eyebrow">ОНЛАЙН БРОНЬДАУ</span><h2>${esc(s.title)}</h2><p>${longDate(s.show_date)} · ${esc(s.show_time)} · ${esc(s.hall_name)} · ${money(s.price)} / билет</p><div style="max-width:340px;margin-top:12px">${fillHtml(state.occupied.size,s.capacity)}</div></div>
    <div class="booking-body"><div class="booking-seats"><div class="booking-screen">Э К Р А Н</div>
    <div class="seat-scroll"><div id="seatGrid" class="seat-grid" aria-label="Залдағы орындар"></div></div>
    <div class="seats-legend"><span><i class="legend-dot"></i> Бос</span><span><i class="legend-dot selected"></i> Таңдалған</span><span><i class="legend-dot occupied"></i> Броньдалған</span></div>
    <p class="seat-hint">1 броньға 8 орынға дейін таңдауға болады. Схеманы көлденең жылжытуға болады.</p></div>
    <div class="booking-form-wrap"><h3>Билет деректері</h3><form id="bookingForm" class="form-stack">
      <label>Аты-жөніңіз<input name="full_name" required minlength="2" maxlength="100" placeholder="Аты-жөніңіз" autocomplete="name"></label>
      <label>Телефон нөмірі<input name="phone" required minlength="10" placeholder="+77001234567" autocomplete="tel"></label>
      <label>Email (міндетті емес)<input name="email" type="email" placeholder="mail@example.com" autocomplete="email"></label>
      ${state.snacks.length?`<div class="snack-box"><h4>🍿 Попкорн және сусындар</h4>${state.snacks.map(x=>`<div class="snack-row"><span class="snack-name">${x.emoji} ${esc(x.name)}<small>${money(x.price)}</small></span>
        <span class="stepper"><button type="button" data-snack="${x.id}" data-dir="-1" aria-label="Азайту">−</button><b id="snackQty${x.id}">0</b><button type="button" data-snack="${x.id}" data-dir="1" aria-label="Көбейту">+</button></span></div>`).join('')}</div>`:''}
      <div class="booking-summary"><div><span>Таңдалған орын</span><strong id="selectedNames">—</strong></div><div><span>Билет саны</span><strong id="selectedCount">0</strong></div><div><span>Билет сомасы</span><strong id="ticketSum">0 ₸</strong></div><div><span>Тағамдар</span><strong id="snackSum">0 ₸</strong></div><div><span>Жалпы сома</span><strong class="booking-total" id="bookingTotal">0 ₸</strong></div></div>
      <button class="btn btn-primary btn-block" type="submit" id="confirmBooking" disabled>Броньды растау →</button>
      <small>Нақты төлем алынбайды. Бронь PostgreSQL базасына сақталады.</small></form></div></div>`;
  const html=[];
  for(let n=1;n<=s.capacity;n++){
    const busy=state.occupied.has(n);
    html.push(`<button type="button" class="seat ${busy?'occupied':''}" data-seat="${n}" ${busy?'disabled':''} title="${seatName(n)}" aria-label="${seatName(n)} ${busy?'бос емес':'бос'}">${seatName(n)}</button>`);
  }
  $('#seatGrid').innerHTML=html.join('');
  if(state.user){const f=$('#bookingForm');f.elements.full_name.value=state.user.full_name;f.elements.phone.value=state.user.phone;f.elements.email.value=state.user.email;}
  updateBookingSummary();
}
function updateBookingSummary() {
  const chosen=[...state.selectedSeats].sort((a,b)=>a-b);
  $('#selectedNames').textContent=chosen.length?chosen.map(seatName).join(', '):'—';
  $('#selectedCount').textContent=String(chosen.length);
  const snackSum=state.snacks.reduce((n,x)=>n+x.price*(state.cart[x.id]||0),0);
  const ticketSum=chosen.length*Number(state.booking.price);
  $('#ticketSum').textContent=money(ticketSum);$('#snackSum').textContent=money(snackSum);
  $('#bookingTotal').textContent=money(ticketSum+snackSum);
  $('#confirmBooking').disabled=chosen.length===0;
}
function changeSnack(id,dir) {
  const q=Math.max(0,Math.min(10,(state.cart[id]||0)+dir));
  state.cart[id]=q;const el=document.getElementById('snackQty'+id);if(el)el.textContent=q;
  updateBookingSummary();
}
const REFUND_REASONS=['Жоспарым өзгерді','Ауырып қалдым','Қате сеанс не орын таңдадым','Уақыты сәйкес келмеді','Фильмді көргім келмейді','Басқа'];
function openRefund(id) {
  const b=(state.history||[]).find(x=>x.id===id); if(!b) return;
  $('#modalContent').innerHTML=`<div class="booking-header"><span class="eyebrow">АҚШАНЫ ҚАЙТАРУ</span><h2>Билетті қайтару</h2><p>Билет бағасы мен тағам сомасы толық қайтарылады, орындар қайта босайды.</p></div>
  <div class="refund-body">
    <div class="refund-ticket"><img src="${posterOf(b)}" alt="${esc(b.title)}"><div>
      <h3>${esc(b.title)}</h3><p><b>${longDate(b.show_date)}</b> · ${esc(b.show_time)}</p><p>${esc(b.hall_name)}</p>
      <p>Орындар: <b>${b.seats.map(seatName).join(', ')}</b></p>${b.snacks&&b.snacks.length?`<p>🍿 ${snackLines(b.snacks)}</p>`:''}
      <p class="code-chip">${esc(b.code)}</p></div>
      <div class="refund-amount"><small>Қайтарылатын сома</small><strong>${money(b.total)}</strong></div></div>
    <form id="refundForm" class="form-stack refund-form" data-booking="${b.id}" novalidate>
      <label>Қайда қайтарылады — банк картасы
        <input id="refundCard" name="card" inputmode="numeric" autocomplete="cc-number" placeholder="0000 0000 0000 0000" maxlength="23" required>
        <small>🔒 Карта нөмірі сақталмайды, тек соңғы 4 цифры жазылады.</small></label>
      <label>Қайтару себебі
        <select name="reason" id="refundReason" required><option value="">Себепті таңдаңыз...</option>${REFUND_REASONS.map(r=>`<option>${esc(r)}</option>`).join('')}</select></label>
      <label>Түсініктеме <span class="muted" id="refundCommentHint">(міндетті емес)</span>
        <textarea name="comment" rows="3" maxlength="300" placeholder="Қосымша айтқыңыз келсе..."></textarea></label>
      <label class="check-row"><input type="checkbox" name="agree" required> Қайтару шарттарымен келісемін: сеанс басталуына кемінде 1 сағат қалуы керек, брондау бұзылады.</label>
      <div class="refund-actions"><button type="button" class="btn btn-outline" data-close-modal>Болдырмау</button>
      <button class="btn btn-danger" type="submit">↩ Ақшаны қайтару · ${money(b.total)}</button></div>
      <p class="form-notice muted">Демо-жоба: нақты банк операциясы жасалмайды.</p>
    </form></div>`;
  openModal();
}
function selectSeat(number) {
  if(!state.booking || number<1 || number>state.booking.capacity || state.occupied.has(number)) return;
  if(state.selectedSeats.has(number)) state.selectedSeats.delete(number);
  else {
    if(state.selectedSeats.size===8) return toast('Бір броньға ең көбі 8 орын таңдауға болады.',true);
    state.selectedSeats.add(number);
  }
  const seat=document.querySelector(`[data-seat="${number}"]`);
  if(seat) seat.classList.toggle('selected',state.selectedSeats.has(number));
  updateBookingSummary();
}
function preparePrint(ticket) {
  $$('.print-ticket').forEach(x=>x.remove());
  const print=document.createElement('div'); print.className='print-ticket';
  print.innerHTML=`<h1>🎬 КИНО ТЕАТР</h1><h2>Электрондық бронь</h2><p><b>Бронь коды:</b> ${esc(ticket.code)}</p>
   <p><b>Фильм:</b> ${esc(ticket.title || state.booking?.title || 'Кино')}</p><p><b>Күні:</b> ${esc(ticket.show_date || state.booking?.show_date || '')}</p>
   <p><b>Уақыты:</b> ${esc(ticket.show_time || state.booking?.show_time || '')}</p><p><b>Зал:</b> ${esc(ticket.hall_name || state.booking?.hall_name || '')}</p>
   <p><b>Орын:</b> ${(ticket.seats||[]).map(seatName).join(', ')}</p>${ticket.status==='refunded'?'<p><b>⚠ Қайтарылған — билет жарамсыз</b></p>':''}${ticket.snacks&&ticket.snacks.length?`<p><b>Тағам:</b> ${snackLines(ticket.snacks)}</p>`:''}<p><b>Сома:</b> ${money(ticket.total)}</p><hr><small>Бұл студенттік жобадағы бронь, нақты төлем жасалмаған.</small>`;
  document.body.appendChild(print);
}
async function submitBooking(form) {
  const btn=form.querySelector('button[type="submit"]');btn.disabled=true;btn.textContent='Сақталып жатыр...';
  try {
    const data={showtime_id:state.booking.id,full_name:form.elements.full_name.value,phone:form.elements.phone.value,
      email:form.elements.email.value,seats:[...state.selectedSeats],
      snacks:Object.entries(state.cart).filter(([,q])=>q>0).map(([id,q])=>({id:Number(id),qty:q}))};
    const result=await api('/api/bookings',jsonOptions(data));
    preparePrint({...result,...state.booking});
    const code=result.code,phone=result.phone;
    $('#modalContent').innerHTML=`<div class="booking-success"><span class="success-icon">✓</span>
      <h2>Бронь сәтті жасалды!</h2><p>Орындарыңыз сақталды. Төмендегі кодты жоғалтып алмаңыз.</p>
      <div class="ticket-code">${esc(code)}</div><p>Орындар: ${result.seats.map(seatName).join(', ')} · ${money(result.total)}</p>${result.snacks&&result.snacks.length?`<p>🍿 ${snackLines(result.snacks)}</p>`:''}
      <div class="hero-buttons" style="justify-content:center;flex-wrap:wrap"><button class="btn btn-primary" id="printTicketBtn">Билетті басып шығару 🖨</button>
      <button class="btn btn-outline" id="showMyTicketBtn">Менің билетім →</button></div><small>${state.user?'Билет «Кабинет» бөлімінде сатып алу тарихында сақталды.':'Бронь коды мен телефон нөмірін сақтап алыңыз. Тіркелгіге кірсеңіз, барлық билет кабинетте сақталады.'}</small></div>`;
    $('#lookupCode').value=code;$('#lookupPhone').value=phone;
    await renderHomeSessions();
    toast('Бронь PostgreSQL базасына сақталды!');
  } catch(e) {
    toast(e.message,true);btn.disabled=false;btn.textContent='Броньды растау →';
    if(/орын/.test(e.message)) {
      const existing=await api(`/api/showtimes/${state.booking.id}/seats`).catch(()=>null);
      if(existing) { state.occupied=new Set(existing.occupied);state.selectedSeats.clear();renderBooking(); }
    }
  }
}
function foundTicket(ticket) {
  preparePrint(ticket);
  $('#ticketSearchResult').innerHTML=`<div class="ticket-result"><h3>✓ Билет табылды!</h3><div class="ticket-code">${esc(ticket.code)}</div>
   <p><b>Иесі:</b> ${esc(ticket.full_name)}</p><p><b>Фильм:</b> ${esc(ticket.title)}</p>
   <p><b>Күні:</b> ${longDate(ticket.show_date)} • ${esc(ticket.show_time)}</p>
   <p><b>Залы:</b> ${esc(ticket.hall_name)}</p><p><b>Орындары:</b> ${(ticket.seats||[]).map(seatName).join(', ')}</p>${ticket.status==='refunded'?'<p><b>⚠ Қайтарылған — билет жарамсыз</b></p>':''}${ticket.snacks&&ticket.snacks.length?`<p><b>🍿 Тағам:</b> ${snackLines(ticket.snacks)}</p>`:''}
   <p><b>Сомасы:</b> ${money(ticket.total)}</p><button class="btn btn-outline" id="printTicketBtn" style="margin-top:14px">🖨 Билетті басып шығару</button></div>`;
}
async function renderAdmin() {
  if(!state.adminToken) {
    $('#adminRoot').innerHTML=`<div class="admin-login"><h2>🔐 Әкімші ретінде кіру</h2><p>Құпиясөзді <code>.env</code> файлындағы <code>ADMIN_PASSWORD</code> жолынан орнатыңыз.</p>
      <form id="adminLoginForm" class="form-stack"><label>Құпиясөз<input name="password" type="password" required placeholder="Әкімші құпиясөзі"></label>
      <button type="submit" class="btn btn-primary btn-block">Кіру →</button></form></div>`;return;
  }
  $('#adminRoot').innerHTML='<div class="loading-card">Статистика жүктелуде...</div>';
  try {
    const data=await api('/api/admin/dashboard',{headers:{'x-admin-token':state.adminToken}});
    const v=data.summary;
    $('#adminRoot').innerHTML=`<div class="admin-heading"><h2>Басқару панелі</h2><button class="btn btn-ghost btn-small" id="adminLogout">Шығу</button></div>
      <div class="admin-metrics"><div class="admin-metric"><b>${v.movies}</b><small>Фильм</small></div><div class="admin-metric"><b>${v.upcoming}</b><small>Алдағы сеанс</small></div>
      <div class="admin-metric"><b>${v.bookings}</b><small>Бронь</small></div><div class="admin-metric"><b>${v.tickets}</b><small>Сатуға резервтелген орын</small></div>
      <div class="admin-metric"><b>${money(v.revenue)}</b><small>Бронь сомасы (демо)</small></div><div class="admin-metric"><b>${money(v.refunded)}</b><small>Қайтарылған сома</small></div>
      <div class="admin-metric"><b>${v.users}</b><small>Тіркелген қолданушы</small></div><div class="admin-metric"><b>${v.ratings}</b><small>Көрермен бағасы</small></div></div>
      <div class="admin-grid"><div class="panel"><h3>Жаңа фильм қосу</h3><form id="adminMovieForm" class="form-stack">
      <label>Фильм атауы<input name="title" required minlength="2" placeholder="Фильм атауы"></label>
      <label>Жанр<input name="genre" required placeholder="Комедия"></label>
      <label>Ұзақтығы (мин)<input name="duration" required type="number" min="30" max="300" value="110"></label>
      <label>Жас шектеуі<select name="age_rating"><option>0+</option><option>6+</option><option selected>12+</option><option>16+</option><option>18+</option></select></label>
      <label>Афиша суреті (сілтеме, міндетті емес)<input name="poster_url" placeholder="https://.../poster.jpg"></label>
      <label>Ел<input name="country" value="Қазақстан"></label>
      <label>Шыққан жылы<input name="release_year" type="number" min="1950" max="2100" value="2026"></label>
      <label>Сипаттама<textarea name="description" required minlength="10" rows="3" placeholder="Фильм туралы қысқаша..."></textarea></label>
      <button type="submit" class="btn btn-primary btn-block">Фильм қосу</button></form></div>
      <div class="panel"><h3>Жаңа сеанс қосу</h3><form id="adminShowtimeForm" class="form-stack">
      <label>Фильм<select name="movie_id" required>${state.movies.map(m=>`<option value="${m.id}">${esc(m.title)}</option>`).join('')}</select></label>
      <label>Зал<select name="hall_id" required>${state.halls.map(h=>`<option value="${h.id}">${esc(h.name)} — ${h.capacity} орын</option>`).join('')}</select></label>
      <label>Күні<input name="show_date" type="date" min="${localDate(new Date())}" value="${localDate(new Date())}" required></label>
      <label>Уақыты<input name="show_time" type="time" value="19:00" required></label>
      <label>Бағасы (₸)<input name="price" type="number" min="500" value="3000" required></label>
      <button type="submit" class="btn btn-primary btn-block">Сеанс қосу</button></form></div></div>
      <h3>Сеанстардың толуы (сатылған орындар)</h3><div class="admin-list"><table><thead><tr><th>Фильм</th><th>Күн, уақыт</th><th>Зал</th><th>Сатылды</th><th>Қалды</th><th style="min-width:160px">Толуы</th></tr></thead><tbody>
      ${data.fill.length?data.fill.map(f=>`<tr><td>${esc(f.title)}</td><td>${esc(f.show_date)} ${esc(f.show_time)}</td><td>${esc(f.hall_name)}</td><td>${f.sold} / ${f.capacity}</td><td>${f.capacity-f.sold}</td><td>${fillHtml(f.sold,f.capacity)}</td></tr>`).join(''):'<tr><td colspan="6">Әзірге орын сатылған сеанс жоқ.</td></tr>'}</tbody></table></div>
      <h3 style="margin-top:34px">Көрермендер рейтингі</h3><div class="admin-list"><table><thead><tr><th>Фильм</th><th>Орташа баға</th><th>Дауыс саны</th></tr></thead><tbody>
      ${data.ratings.length?data.ratings.map(r=>`<tr><td>${esc(r.title)}</td><td>★ ${r.avg.toFixed(1)}</td><td>${r.votes}</td></tr>`).join(''):'<tr><td colspan="3">Әзірге баға қойылмаған.</td></tr>'}</tbody></table></div>
      <h3 style="margin-top:34px">Соңғы броньдар (100-ге дейін)</h3><div class="admin-list"><table><thead><tr><th>Код</th><th>Аты-жөні</th><th>Аккаунт</th><th>Фильм</th><th>Күн, уақыт</th><th>Орын</th><th>Сома</th><th>Әрекет</th></tr></thead><tbody>
      ${data.bookings.length?data.bookings.map(b=>`<tr><td>${esc(b.code)}</td><td>${esc(b.full_name)}<br><small>${esc(b.phone)}</small></td><td>${b.user_email?esc(b.user_email):'<span class="muted">қонақ</span>'}</td><td>${esc(b.title)}${b.snacks&&b.snacks.length?`<br><small>🍿 ${snackLines(b.snacks)}</small>`:''}</td><td>${esc(b.show_date)} ${esc(b.show_time)}</td>
      <td>${(b.seats||[]).map(seatName).join(', ')}</td><td>${b.status==='refunded'?`<s>${money(b.total)}</s><br><small>↩ қайтарылды${b.refund_reason?': '+esc(b.refund_reason):''}${b.refund_card_last4?' · •••• '+esc(b.refund_card_last4):''}</small>`:money(b.total)}</td><td><button data-admin-delete="${b.id}">Жою</button></td></tr>`).join(''):'<tr><td colspan="8">Әзірге бронь жоқ.</td></tr>'}</tbody></table></div>
      <h3 style="margin-top:40px">Байланыс хабарламалары (${v.messages})</h3><div class="admin-messages">
      ${data.messages.length?data.messages.map(m=>`<div class="admin-message"><strong>${esc(m.full_name)} · ${esc(m.email)}</strong><p>${esc(m.message)}</p></div>`).join(''):'<p class="muted">Хабарлама жоқ.</p>'}</div>`;
  } catch(e) {
    if(/Әкімші/.test(e.message)) {state.adminToken='';sessionStorage.removeItem('kino_admin_token');renderAdmin();}
    else $('#adminRoot').innerHTML=`<div class="error-message">${esc(e.message)}</div>`;
  }
}
// Бір ғана оқиға тыңдағышы динамикалық батырмалардың бәрін ұстайды.
document.addEventListener('click',async e=>{
  const pageBtn=e.target.closest('[data-page]');
  if(pageBtn) {e.preventDefault();if(!$('#modal').hidden)closeModal();showPage(pageBtn.dataset.page);return;}
  if(e.target.closest('#themeBtn')) {applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');return;}
  const refundBtn=e.target.closest('[data-refund]');
  if(refundBtn) {openRefund(Number(refundBtn.dataset.refund));return;}
  const snackBtn=e.target.closest('[data-snack]');
  if(snackBtn) {changeSnack(Number(snackBtn.dataset.snack),Number(snackBtn.dataset.dir));return;}
  const rateBtn=e.target.closest('[data-rate]');
  if(rateBtn) {rateMovie(Number(rateBtn.dataset.rateMovie),Number(rateBtn.dataset.rate));return;}
  const authTab=e.target.closest('[data-auth-tab]');
  if(authTab) {state.authTab=authTab.dataset.authTab;renderAccount();return;}
  if(e.target.closest('[data-user-logout]')) {
    try {await api('/api/auth/logout',jsonOptions({}));} catch(_) {}
    await setSession('',null);toast('Тіркелгіден шықтыңыз.');renderAccount();return;
  }
  if(e.target.closest('[data-close-modal]')) {closeModal();return;}
  const movieBtn=e.target.closest('[data-open-movie]');
  if(movieBtn) {movieDetails(Number(movieBtn.dataset.openMovie));return;}
  const showBtn=e.target.closest('[data-book-showtime]');
  if(showBtn) {openBooking(Number(showBtn.dataset.bookShowtime));return;}
  const seatBtn=e.target.closest('[data-seat]');
  if(seatBtn) {selectSeat(Number(seatBtn.dataset.seat));return;}
  const genreBtn=e.target.closest('[data-genre]');
  if(genreBtn) {state.genre=genreBtn.dataset.genre;renderMovies();return;}
  const dateBtn=e.target.closest('[data-date]');
  if(dateBtn) {state.date=dateBtn.dataset.date;loadSessions();return;}
  const movieGo=e.target.closest('[data-go-movie-sessions]');
  if(movieGo) {state.movieFilter=String(movieGo.dataset.goMovieSessions);closeModal();showPage('sessions');return;}
  if(e.target.closest('#menuBtn')) {const nav=$('#mainNav');nav.classList.toggle('open');$('#menuBtn').setAttribute('aria-expanded',nav.classList.contains('open'));return;}
  if(e.target.closest('#printTicketBtn')) {window.print();return;}
  if(e.target.closest('#showMyTicketBtn')) {closeModal();if(state.user){showPage('account');return;}showPage('tickets');$('#ticketSearchForm').requestSubmit();return;}
  if(e.target.closest('#adminLogout')) {
    try {await api('/api/admin/logout',jsonOptions({},true));} catch(_) {}
    state.adminToken='';sessionStorage.removeItem('kino_admin_token');renderAdmin();return;
  }
  const deleteBtn=e.target.closest('[data-admin-delete]');
  if(deleteBtn) {
    if(!confirm('Осы броньды жойғыңыз келе ме? Бос орындар қайта ашылады.')) return;
    try {await api('/api/admin/bookings/'+deleteBtn.dataset.adminDelete,{method:'DELETE',headers:{'x-admin-token':state.adminToken}});toast('Бронь жойылды.');renderAdmin();}
    catch(err) {toast(err.message,true);}return;
  }
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && !$('#modal').hidden)closeModal();
  if((e.key==='Enter'||e.key===' ') && e.target.matches('[data-open-movie]')) {e.preventDefault();movieDetails(Number(e.target.dataset.openMovie));}
});
$('#movieSearch').addEventListener('input',e=>{state.search=e.target.value;renderMovies();});
$('#movieCountry').addEventListener('change',e=>{state.country=e.target.value;renderMovies();});
$('#movieSort').addEventListener('change',e=>{state.sort=e.target.value;renderMovies();});
$('#sessionMovie').addEventListener('change',e=>{state.movieFilter=e.target.value;renderSessionList();});
window.addEventListener('hashchange',()=>showPage(location.hash.slice(1)));

document.addEventListener('submit',async e=>{
  const form=e.target;
  if(!['ticketSearchForm','contactForm','bookingForm','adminLoginForm','adminMovieForm','adminShowtimeForm','loginForm','registerForm','refundForm'].includes(form.id))return;
  e.preventDefault();
  if(form.id==='refundForm'){
    const fd=Object.fromEntries(new FormData(form));
    const digits=String(fd.card||'').replace(/\D/g,'');
    if(digits.length<13) return toast('Карта нөмірін толық енгізіңіз (16 цифр).',true);
    if(!fd.reason) return toast('Қайтару себебін таңдаңыз.',true);
    if(fd.reason==='Басқа'&&String(fd.comment||'').trim().length<3) return toast('Себебін қысқаша жазыңыз.',true);
    if(!fd.agree) return toast('Қайтару шарттарымен келісіңіз.',true);
    const btn=form.querySelector('[type=submit]');btn.disabled=true;
    try {
      const r=await api(`/api/my/bookings/${form.dataset.booking}/refund`,jsonOptions({card:digits,reason:fd.reason,comment:fd.comment}));
      $('#modalContent').innerHTML=`<div class="booking-success"><span class="success-icon">↩</span><h2>Ақша қайтарылды</h2>
        <p><b>${money(r.refunded)}</b> «•••• ${esc(r.card_last4)}» картасына қайтарылады.</p><p>${r.seats} орын қайта босады.</p>
        <button class="btn btn-primary" type="button" data-close-modal>Жақсы</button></div>`;
      renderAccount();
    } catch(err) {btn.disabled=false;toast(err.message,true);}
    return;
  }
  if(form.id==='loginForm'||form.id==='registerForm'){
    const url=form.id==='loginForm'?'/api/auth/login':'/api/auth/register';
    try {const r=await api(url,jsonOptions(Object.fromEntries(new FormData(form))));
      await setSession(r.token,r.user);toast(form.id==='loginForm'?'Қош келдіңіз, '+r.user.full_name+'!':'Тіркелгі жасалды!');renderAccount();}
    catch(err){toast(err.message,true);}return;
  }
  if(form.id==='bookingForm'){await submitBooking(form);return;}
  if(form.id==='ticketSearchForm'){
    $('#ticketSearchResult').textContent='Бронь ізделуде...';
    try {const ticket=await api('/api/booking-search',jsonOptions({code:$('#lookupCode').value,phone:$('#lookupPhone').value}));foundTicket(ticket);}
    catch(err){$('#ticketSearchResult').innerHTML=`<div class="error-message">${esc(err.message)}</div>`;}return;
  }
  if(form.id==='contactForm'){
    const data=Object.fromEntries(new FormData(form));
    try {const result=await api('/api/contact',jsonOptions(data));$('#contactStatus').textContent=result.message;$('#contactStatus').style.color='#76e6bd';form.reset();}
    catch(err){$('#contactStatus').textContent=err.message;$('#contactStatus').style.color='#ff9cab';}return;
  }
  if(form.id==='adminLoginForm'){
    try {const data=await api('/api/admin/login',jsonOptions({password:form.elements.password.value}));
      state.adminToken=data.token;sessionStorage.setItem('kino_admin_token',data.token);toast('Әкімші панеліне кірдіңіз.');renderAdmin();}
    catch(err){toast(err.message,true);}return;
  }
  if(form.id==='adminMovieForm'){
    try {await api('/api/admin/movies',jsonOptions(Object.fromEntries(new FormData(form)),true));
      toast('Жаңа фильм қосылды!');state.movies=await api('/api/movies');renderMovies();renderAdmin();}
    catch(err){toast(err.message,true);}return;
  }
  if(form.id==='adminShowtimeForm'){
    try {await api('/api/admin/showtimes',jsonOptions(Object.fromEntries(new FormData(form)),true));
      toast('Жаңа сеанс сақталды!');renderAdmin();}
    catch(err){toast(err.message,true);}return;
  }
});

async function init() {
  applyTheme(document.documentElement.dataset.theme || 'light');
  if (state.userToken) {
    try { state.user = (await api('/api/auth/me')).user; }
    catch (e) { if (/тіркелгі/.test(e.message)) { state.userToken = ''; localStorage.removeItem('kino_user_token'); } }
  }
  updateUserBtn();
  renderDateTabs();
  try {
    const [movies,halls]=await Promise.all([api('/api/movies'),api('/api/halls')]);
    state.movies=movies;state.halls=halls;renderMovies();renderHalls();renderHomeSessions();
  } catch(e) {
    const message=`<div class="error-message">${esc(e.message)}<br><br>pgAdmin-де <b>database.sql</b> файлын орындаңыз, содан кейін <b>.env</b> құпиясөзін тексеріңіз.</div>`;
    $('#homeMovies').innerHTML=message;$('#homeSessions').innerHTML=message;
    $('#allMovies').innerHTML=message;$('#hallsGrid').innerHTML=message;
    toast(e.message,true);
  }
  showPage(location.hash.slice(1)||'home');
}

async function renderAccount() {
  const root = $('#accountRoot');
  if (!state.user) {
    const login = state.authTab === 'login';
    root.innerHTML = `<div class="account-grid"><div class="panel">
      <div class="tabs"><button type="button" data-auth-tab="login" class="${login?'active':''}">Кіру</button><button type="button" data-auth-tab="register" class="${login?'':'active'}">Тіркелу</button></div>
      ${login ? `<form id="loginForm" class="form-stack"><label>Email<input name="email" type="email" required autocomplete="email" placeholder="mail@example.com"></label>
        <label>Құпиясөз<input name="password" type="password" required autocomplete="current-password" placeholder="Құпиясөз"></label>
        <button class="btn btn-primary btn-block" type="submit">Кіру →</button></form>`
      : `<form id="registerForm" class="form-stack"><label>Аты-жөніңіз<input name="full_name" required minlength="2" maxlength="100" autocomplete="name" placeholder="Аты-жөніңіз"></label>
        <label>Email<input name="email" type="email" required autocomplete="email" placeholder="mail@example.com"></label>
        <label>Телефон нөмірі<input name="phone" required minlength="10" autocomplete="tel" placeholder="+77001234567"></label>
        <label>Құпиясөз (кемінде 6 таңба)<input name="password" type="password" required minlength="6" autocomplete="new-password" placeholder="Құпиясөз"></label>
        <button class="btn btn-primary btn-block" type="submit">Тіркелу →</button></form>`}</div>
      <div class="ticket-side"><span class="ticket-side-icon">👤</span><h2>Жеке кабинет</h2>
      <p>Тіркелсеңіз: сатып алған билеттеріңіздің тарихы сақталады, фильмдерге 1–5 жұлдыз баға қоя аласыз, броньдау кезінде деректер өзі толады.</p>
      <div class="ticket-side-footer">КИНО ТЕАТР <span>•</span> СЕНІҢ КИНО ӘЛЕМІҢ</div></div></div>`;
    return;
  }
  root.innerHTML = '<div class="loading-card">Тарих жүктелуде...</div>';
  try {
    const list = await api('/api/my/bookings');
    state.history = list;
    const active = list.filter(b => b.status !== 'refunded');
    const tickets = active.reduce((n, b) => n + b.seats.length, 0);
    const spent = active.reduce((n, b) => n + Number(b.total), 0);
    const refunded = list.filter(b => b.status === 'refunded').reduce((n, b) => n + Number(b.refund_amount || 0), 0);
    const upcoming = active.filter(b => !isPassed(b)).length;
    root.innerHTML = `<div class="profile-head"><div class="profile-id"><div class="profile-avatar">${esc(state.user.full_name.trim()[0].toUpperCase())}</div>
      <div><h2>${esc(state.user.full_name)}</h2><p>${esc(state.user.email)} · ${esc(state.user.phone)}</p></div></div>
      <button class="btn btn-ghost btn-small" type="button" data-user-logout>Шығу</button></div>
      <div class="stat-cards"><div class="stat-card"><b>${active.length}</b><small>Бронь / сатып алу</small></div><div class="stat-card"><b>${tickets}</b><small>Билет (орын)</small></div>
      <div class="stat-card"><b>${money(spent)}</b><small>Жалпы сома${refunded?` · қайтарылды ${money(refunded)}`:''}</small></div><div class="stat-card"><b>${upcoming}</b><small>Алдағы сеанс</small></div></div>
      <div class="section-heading" style="margin-bottom:18px"><div><h2 style="font-size:28px;margin:0">Сатып алу тарихы</h2></div><button class="text-button" data-page="sessions">Жаңа билет алу ↗</button></div>
      <div class="history-list">${list.length ? list.map(b => {
        const passed = isPassed(b), isRefunded = b.status === 'refunded';
        return `<article class="history-card"><img src="${posterOf(b)}" alt="${esc(b.title)}">
        <div class="history-main"><span class="badge ${isRefunded?'refunded':passed?'past':''}">${isRefunded?'Ақша қайтарылды':passed?'Көрілді':'Алдағы сеанс'}</span><h3 style="margin-top:8px">${esc(b.title)}</h3>
          <p><b>${longDate(b.show_date)}</b> · ${esc(b.show_time)} · ${esc(b.hall_name)}</p>
          <p>Орындар: <b>${b.seats.map(seatName).join(', ')}</b> (${b.seats.length} билет)</p>
          ${b.snacks&&b.snacks.length?`<p>🍿 Тағам: <b>${snackLines(b.snacks)}</b></p>`:''}<p class="code-chip">${esc(b.code)}</p><p class="muted">Сатып алынған: ${new Date(b.created_at).toLocaleString('kk-KZ',{timeZone:'Asia/Almaty'})}</p></div>
        <div class="history-side"><div style="text-align:right"><strong>${isRefunded?`<s class="muted">${money(b.total)}</s>`:money(b.total)}</strong>${isRefunded?`<br><small class="refund-note">↩ ${money(b.refund_amount)} қайтарылды${b.refund_card_last4?' · •••• '+esc(b.refund_card_last4):''}</small>${b.refund_reason?`<br><small class="muted">Себебі: ${esc(b.refund_reason)}</small>`:''}`:''}</div>${b.can_refund?`<button class="btn btn-danger btn-small" type="button" data-refund="${b.id}" data-title="${esc(b.title)}" data-sum="${b.total}">↩ Билетті қайтару</button>`:(!isRefunded&&!passed?'<small class="muted">Қайтару мерзімі өтті (сеансқа &lt; 1 сағат)</small>':'')}<div><small>${b.my_score?'Сіздің бағаңыз':'Фильмді бағалаңыз'}</small><br>${starsHtml(b.my_score||0,{movie:b.movie_id})}</div></div></article>`;
      }).join('') : '<div class="empty-state">Әзірге билет алмадыңыз. «Сеанстар» бөлімінен алғашқы билетіңізді таңдаңыз!</div>'}</div>`;
  } catch (e) {
    if (/тіркелгі/.test(e.message)) { await setSession('', null); return renderAccount(); }
    root.innerHTML = `<div class="error-message">${esc(e.message)}</div>`;
  }
}

async function renderJournal() {
  const root = $('#journalRoot');

  if (!state.adminToken) {
    root.innerHTML = '<p>Алдымен Әкімші панеліне кіріңіз.</p>';
    return;
  }

  try {
    const data = await api('/api/admin/journal', {
      headers: { 'x-admin-token': state.adminToken }
    });

    const actor = sessionStorage.getItem('journal_actor') || '';

    root.innerHTML = `
      <h2>Жаңа өнім қосу</h2>

      <form id="journalForm" class="form-stack">
        <label>Кім жасады?
          <input name="actor" id="journalActor"
                 value="${esc(actor)}" required>
        </label>

        <label>Өнім атауы
          <input name="product_name" required>
        </label>

        <label>Өнім саны
          <input name="quantity" type="number" required>
        </label>

        <button class="btn btn-primary" type="submit">
          Өнім қосу
        </button>
      </form>

      <h2>Қоймадағы өнімдер</h2>
      <div class="journal-table-wrap">
        <table class="journal-table">
          <tr>
            <th>ID</th><th>Өнім</th><th>Саны</th><th>Әрекет</th>
          </tr>
          ${data.products.map(p => `
            <tr>
              <td>${p.id}</td>
              <td>${esc(p.product_name)}</td>
              <td>${p.quantity}</td>
              <td>
                <button data-journal-action="edit"
                        data-id="${p.id}"
                        data-quantity="${p.quantity}">Өзгерту</button>
                <button data-journal-action="delete"
                        data-id="${p.id}">Өшіру</button>
              </td>
            </tr>
          `).join('')}
        </table>
      </div>

      <h2>Өзгерістер тарихы</h2>
      <div class="journal-table-wrap">
        <table class="journal-table">
          <tr>
            <th>Кім?</th><th>Қашан?</th><th>Өнім</th>
            <th>Әрекет</th><th>Ескі</th><th>Жаңа</th>
          </tr>
          ${data.history.map(h => `
            <tr>
              <td>${esc(h.changed_by)}</td>
              <td>${new Date(h.changed_at).toLocaleString('kk-KZ', {
                timeZone: 'Asia/Almaty'
              })}</td>
              <td>${esc(h.product_name)}</td>
              <td>${esc(h.action)}</td>
              <td>${h.old_quantity ?? '—'}</td>
              <td>${h.new_quantity ?? '—'}</td>
            </tr>
          `).join('')}
        </table>
      </div>
    `;
  } catch (err) {
    root.innerHTML = `<p class="error-message">${esc(err.message)}</p>`;
  }
}

// Өнім қосу формасы
document.addEventListener('submit', async e => {
  if (e.target.id !== 'journalForm') return;
  e.preventDefault();

  const form = e.target;
  const actor = form.elements.actor.value.trim();

  sessionStorage.setItem('journal_actor', actor);

  try {
    await api('/api/admin/inventory', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': state.adminToken
      },
      body: JSON.stringify({
        actor,
        product_name: form.elements.product_name.value,
        quantity: Number(form.elements.quantity.value)
      })
    });

    toast('Өнім қосылды!');
    renderJournal();
  } catch (err) {
    toast(err.message, true);
  }
});

// Өнімді өзгерту немесе өшіру
document.addEventListener('click', async e => {
  const btn = e.target.closest('[data-journal-action]');
  if (!btn) return;

  const actor = ($('#journalActor')?.value || '').trim();

  if (actor.length < 2) {
    toast('Алдымен атыңызды жазыңыз.', true);
    return;
  }

  sessionStorage.setItem('journal_actor', actor);

  const id = btn.dataset.id;
  const action = btn.dataset.journalAction;
  let method, body;

  if (action === 'edit') {
    const value = prompt('Жаңа санды енгізіңіз:', btn.dataset.quantity);
    if (value === null) return;

    if (!/^-?\d+$/.test(value.trim())) {
      toast('Бүтін сан енгізіңіз.', true);
      return;
    }

    method = 'PATCH';
    body = { actor, quantity: Number(value) };
  } else {
    if (!confirm('Өнімді өшіресіз бе?')) return;
    method = 'DELETE';
    body = { actor };
  }

  try {
    await api('/api/admin/inventory/' + id, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': state.adminToken
      },
      body: JSON.stringify(body)
    });

    toast('Өзгеріс сақталды!');
    renderJournal();
  } catch (err) {
    toast(err.message, true);
  }
});

init();

document.addEventListener('input',e=>{
  if(e.target.id==='refundCard'){const d=e.target.value.replace(/\D/g,'').slice(0,19);e.target.value=d.replace(/(.{4})/g,'$1 ').trim();}
});
document.addEventListener('change',e=>{
  if(e.target.id==='refundReason'){const h=$('#refundCommentHint');if(h)h.textContent=e.target.value==='Басқа'?'(міндетті)':'(міндетті емес)';}
});
