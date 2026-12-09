// КИНО ТЕАТР — Node.js сервері. Сайт → осы файл → PostgreSQL.
require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');
const { randomBytes, scrypt, createHash, timingSafeEqual } = require('crypto');
const { promisify } = require('util');
const scryptAsync = promisify(scrypt);
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const pool = new Pool({
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'kino_teatr_400',
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD || ''
});

app.use(express.json({ limit: '30kb' }));
// Браузер ескі style.css/script.js-ті кэштеп қалмауы үшін
app.use(express.static(path.join(__dirname, 'public'), {
  etag: false, lastModified: false,
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-store, must-revalidate')
}));

// Кішкентай көмекші: async маршруттағы қатені бірдей өңдеу.
const safe = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const clean = value => String(value || '').trim();
const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

const sha256 = text => createHash('sha256').update(text).digest('hex');
const emailOk = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const phoneOk = v => /^\+?[0-9 ()-]{10,22}$/.test(v);
async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await scryptAsync(password, salt, 64);
  return salt + ':' + key.toString('hex');
}
async function checkPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const key = await scryptAsync(password, salt, 64);
  const a = Buffer.from(hash, 'hex');
  return a.length === key.length && timingSafeEqual(a, key);
}
// Пайдаланушы токенін оқу (кірмесе req.user = null).
const readUser = safe(async (req, res, next) => {
  req.user = null;
  const token = clean(req.headers['x-user-token']);
  if (token.length === 48) {
    const db = await pool.query(`SELECT u.id,u.full_name,u.email,u.phone FROM user_sessions s
      JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>NOW()`, [sha256(token)]);
    req.user = db.rows[0] || null;
  }
  next();
});
const requireUser = (req, res, next) => req.user ? next() : res.status(401).json({ error: 'Алдымен тіркелгіге кіріңіз.' });
app.use('/api', readUser);
async function newSession(userId) {
  const token = randomBytes(24).toString('hex');
  await pool.query(`INSERT INTO user_sessions(token_hash,user_id,expires_at) VALUES($1,$2,NOW()+INTERVAL '30 days')`, [sha256(token), userId]);
  pool.query('DELETE FROM user_sessions WHERE expires_at < NOW()').catch(() => {});
  return token;
}

app.get('/api/health', safe(async (req, res) => {
  const db = await pool.query('SELECT NOW() AS time');
  res.json({ ok: true, database: 'connected', time: db.rows[0].time });
}));

app.get('/api/movies', safe(async (req, res) => {
  const db = await pool.query(`SELECT m.id,m.title,m.genre,m.duration,m.age_rating,m.description,m.poster_slug,m.poster_url,
      m.featured,m.country,m.release_year,
      COALESCE(r.avg,0)::float AS avg_rating, COALESCE(r.cnt,0)::int AS votes, ur.score AS my_score
    FROM movies m
    LEFT JOIN (SELECT movie_id, ROUND(AVG(score)::numeric,1) AS avg, COUNT(*) AS cnt FROM movie_ratings GROUP BY movie_id) r ON r.movie_id=m.id
    LEFT JOIN movie_ratings ur ON ur.movie_id=m.id AND ur.user_id=$1
    WHERE m.now_showing
    ORDER BY m.featured DESC, (m.country LIKE '%Қазақстан%') DESC, m.id ASC`, [req.user ? req.user.id : null]);
  res.json(db.rows);
}));

app.get('/api/halls', safe(async (req, res) => {
  const db = await pool.query('SELECT * FROM halls ORDER BY id');
  res.json(db.rows);
}));

const showtimeSql = `
 SELECT s.id, s.movie_id, s.hall_id, m.title, m.genre, m.duration, m.age_rating,
        m.poster_slug, m.poster_url, h.name AS hall_name, h.capacity,
        TO_CHAR(s.show_date, 'YYYY-MM-DD') AS show_date,
        TO_CHAR(s.show_time, 'HH24:MI') AS show_time,
        s.price, COUNT(bs.id)::int AS sold, (h.capacity - COUNT(bs.id))::int AS available
 FROM showtimes s
 JOIN movies m ON m.id = s.movie_id
 JOIN halls h ON h.id = s.hall_id
 LEFT JOIN booked_seats bs ON bs.showtime_id = s.id
 WHERE s.show_date = $1 AND m.now_showing
 GROUP BY s.id, m.id, h.id
 ORDER BY s.show_time, h.name, m.title`;

app.get('/api/showtimes', safe(async (req, res) => {
  const date = clean(req.query.date);
  if (!validDate(date)) return res.status(400).json({ error: 'Күнді YYYY-MM-DD түрінде жазыңыз.' });
  const db = await pool.query(showtimeSql, [date]);
  res.json(db.rows);
}));

app.get('/api/showtimes/:id/seats', safe(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Сеанс ID қате.' });
  const show = await pool.query(`SELECT s.id, s.price, s.movie_id, m.title, h.name AS hall_name, h.capacity,
     TO_CHAR(s.show_date,'YYYY-MM-DD') AS show_date,
     TO_CHAR(s.show_time,'HH24:MI') AS show_time
     FROM showtimes s JOIN halls h ON h.id=s.hall_id
     JOIN movies m ON m.id=s.movie_id WHERE s.id=$1`, [id]);
  if (!show.rows.length) return res.status(404).json({ error: 'Сеанс табылмады.' });
  const seats = await pool.query('SELECT seat_number FROM booked_seats WHERE showtime_id=$1', [id]);
  res.json({ showtime: show.rows[0], occupied: seats.rows.map(x => x.seat_number) });
}));

app.get('/api/snacks', safe(async (req, res) => {
  const db = await pool.query('SELECT id,name,emoji,price FROM snacks WHERE active ORDER BY id');
  res.json(db.rows);
}));

app.post('/api/bookings', safe(async (req, res) => {
  const showtimeId = Number(req.body.showtime_id);
  const fullName = clean(req.body.full_name);
  const phone = clean(req.body.phone);
  const email = clean(req.body.email);
  const seats = req.body.seats;
  const wantSnacks = Array.isArray(req.body.snacks) ? req.body.snacks : [];
  if (wantSnacks.length > 20 || !wantSnacks.every(x => Number.isInteger(x.id) && x.id > 0 && Number.isInteger(x.qty) && x.qty >= 1 && x.qty <= 10) ||
      new Set(wantSnacks.map(x => x.id)).size !== wantSnacks.length)
    return res.status(400).json({ error: 'Тағам санын 1-ден 10-ға дейін таңдаңыз.' });
  if (!Number.isInteger(showtimeId) || showtimeId < 1 || fullName.length < 2 || fullName.length > 100 ||
      !/^\+?[0-9 ()-]{10,22}$/.test(phone) || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
      !Array.isArray(seats) || seats.length < 1 || seats.length > 8 ||
      !seats.every(n => Number.isInteger(n) && n >= 1 && n <= 400) ||
      new Set(seats).size !== seats.length) {
    return res.status(400).json({ error: 'Аты-жөн, телефон және 1–8 дұрыс орын енгізіңіз.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Бір сеансқа екі бронь бір мезетте келсе, кезекпен тексеріледі.
    const show = await client.query(`SELECT s.id,s.price,h.capacity,s.show_date,s.show_time
       FROM showtimes s JOIN halls h ON h.id=s.hall_id
       WHERE s.id=$1 FOR UPDATE OF s`, [showtimeId]);
    if (!show.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Сеанс табылмады.' });
    }
    const session = show.rows[0];
    if (seats.some(n => n > session.capacity)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Мұндай орын бұл залда жоқ.' });
    }
    const when = new Date(session.show_date);
    const [hh, mm] = session.show_time.split(':').map(Number);
    when.setHours(hh, mm, 0, 0);
    if (when <= new Date()) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Өтіп кеткен сеансқа бронь жасауға болмайды.' });
    }
    const busy = await client.query(`SELECT seat_number FROM booked_seats
       WHERE showtime_id=$1 AND seat_number=ANY($2::int[])`, [showtimeId, seats]);
    if (busy.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Таңдалған орынның біреуі броньдалған. Басқа орын таңдаңыз.' });
    }
    const code = 'KT-' + randomBytes(6).toString('hex').toUpperCase();
    let snackTotal = 0; const snackRows = [];
    if (wantSnacks.length) {
      const sn = await client.query('SELECT id,name,emoji,price FROM snacks WHERE active AND id=ANY($1::int[])', [wantSnacks.map(x => x.id)]);
      for (const w of wantSnacks) {
        const row = sn.rows.find(r => r.id === w.id);
        if (!row) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Таңдалған тағам табылмады.' }); }
        snackTotal += row.price * w.qty; snackRows.push({ ...row, qty: w.qty });
      }
    }
    const total = Number(session.price) * seats.length + snackTotal;
    const b = await client.query(`INSERT INTO bookings(code,showtime_id,full_name,phone,email,total,user_id)
       VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,code,total`,
       [code, showtimeId, fullName, phone, email || null, total, req.user ? req.user.id : null]);
    for (const seat of seats) {
      await client.query('INSERT INTO booked_seats(booking_id,showtime_id,seat_number) VALUES($1,$2,$3)',
        [b.rows[0].id, showtimeId, seat]);
    }
    for (const r of snackRows) {
      await client.query('INSERT INTO booking_snacks(booking_id,snack_id,quantity,unit_price) VALUES($1,$2,$3,$4)', [b.rows[0].id, r.id, r.qty, r.price]);
    }
    await client.query('COMMIT');
    res.status(201).json({ code, total, snack_total: snackTotal, snacks: snackRows.map(r => ({ name: r.name, emoji: r.emoji, qty: r.qty, price: r.price })), seats: [...seats].sort((a,b)=>a-b), phone });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') return res.status(409).json({ error: 'Бұл орын әлдеқашан броньдалған.' });
    throw err;
  } finally {
    client.release();
  }
}));

app.post('/api/booking-search', safe(async (req, res) => {
  const code = clean(req.body.code).toUpperCase();
  const phone = clean(req.body.phone);
  if (code.length < 6 || phone.length < 10) return res.status(400).json({ error: 'Бронь коды мен телефоныңызды жазыңыз.' });
  const db = await pool.query(`SELECT b.code,b.full_name,b.total,b.created_at,b.status,b.refund_amount,m.title,h.name AS hall_name,
   TO_CHAR(s.show_date,'YYYY-MM-DD') AS show_date, TO_CHAR(s.show_time,'HH24:MI') AS show_time,
   COALESCE((SELECT ARRAY_AGG(x.seat_number ORDER BY x.seat_number) FROM booked_seats x WHERE x.booking_id=b.id), b.refunded_seats, '{}'::int[]) AS seats,
   (SELECT COALESCE(json_agg(json_build_object('name',sn.name,'emoji',sn.emoji,'qty',bsn.quantity,'price',bsn.unit_price) ORDER BY sn.id),'[]'::json)
       FROM booking_snacks bsn JOIN snacks sn ON sn.id=bsn.snack_id WHERE bsn.booking_id=b.id) AS snacks
   FROM bookings b JOIN showtimes s ON b.showtime_id=s.id
   JOIN movies m ON s.movie_id=m.id JOIN halls h ON s.hall_id=h.id
   WHERE b.code=$1 AND b.phone=$2`, [code,phone]);
  if (!db.rows.length) return res.status(404).json({ error: 'Мұндай бронь табылмады. Код пен телефонды тексеріңіз.' });
  res.json(db.rows[0]);
}));

// ───────── ТІРКЕЛГІ (аккаунт) ─────────
app.post('/api/auth/register', safe(async (req, res) => {
  const fullName = clean(req.body.full_name), email = clean(req.body.email).toLowerCase();
  const phone = clean(req.body.phone), password = String(req.body.password || '');
  if (fullName.length < 2 || fullName.length > 100 || !emailOk(email) || !phoneOk(phone) || password.length < 6 || password.length > 100)
    return res.status(400).json({ error: 'Аты-жөн, email, телефон және кемінде 6 таңбалы құпиясөз енгізіңіз.' });
  try {
    const db = await pool.query('INSERT INTO users(full_name,email,phone,password_hash) VALUES($1,$2,$3,$4) RETURNING id,full_name,email,phone',
      [fullName, email, phone, await hashPassword(password)]);
    res.status(201).json({ token: await newSession(db.rows[0].id), user: db.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Бұл email-мен тіркелгі бұрын жасалған. Кіріңіз.' });
    throw err;
  }
}));
app.post('/api/auth/login', safe(async (req, res) => {
  const email = clean(req.body.email).toLowerCase(), password = String(req.body.password || '');
  const db = await pool.query('SELECT * FROM users WHERE LOWER(email)=$1', [email]);
  const u = db.rows[0];
  if (!u || !(await checkPassword(password, u.password_hash)))
    return res.status(401).json({ error: 'Email немесе құпиясөз қате.' });
  res.json({ token: await newSession(u.id), user: { id: u.id, full_name: u.full_name, email: u.email, phone: u.phone } });
}));
app.get('/api/auth/me', requireUser, (req, res) => res.json({ user: req.user }));
app.post('/api/auth/logout', requireUser, safe(async (req, res) => {
  await pool.query('DELETE FROM user_sessions WHERE token_hash=$1', [sha256(clean(req.headers['x-user-token']))]);
  res.json({ ok: true });
}));

// Менің сатып алу тарихым (билеттер)
app.get('/api/my/bookings', requireUser, safe(async (req, res) => {
  const db = await pool.query(`SELECT b.id,b.code,b.total,b.created_at,b.status,b.refund_amount,b.refunded_at,b.refund_card_last4,b.refund_reason,b.refund_comment,
     (b.status='paid' AND (s.show_date + s.show_time) AT TIME ZONE 'Asia/Almaty' > NOW() + INTERVAL '60 minutes') AS can_refund,
     m.id AS movie_id,m.title,m.poster_slug,m.poster_url,h.name AS hall_name,
     TO_CHAR(s.show_date,'YYYY-MM-DD') AS show_date, TO_CHAR(s.show_time,'HH24:MI') AS show_time,
     COALESCE((SELECT ARRAY_AGG(x.seat_number ORDER BY x.seat_number) FROM booked_seats x WHERE x.booking_id=b.id), b.refunded_seats, '{}'::int[]) AS seats, mr.score AS my_score,
     (SELECT COALESCE(json_agg(json_build_object('name',sn.name,'emoji',sn.emoji,'qty',bsn.quantity,'price',bsn.unit_price) ORDER BY sn.id),'[]'::json)
       FROM booking_snacks bsn JOIN snacks sn ON sn.id=bsn.snack_id WHERE bsn.booking_id=b.id) AS snacks
     FROM bookings b JOIN showtimes s ON s.id=b.showtime_id JOIN movies m ON m.id=s.movie_id
     JOIN halls h ON h.id=s.hall_id
     LEFT JOIN movie_ratings mr ON mr.movie_id=m.id AND mr.user_id=b.user_id
     WHERE b.user_id=$1
     ORDER BY b.id DESC`, [req.user.id]);
  res.json(db.rows);
}));

// 💸 Билетті қайтару — бір ТРАНЗАКЦИЯДА: бронь құлыптанады, орындар босайды, бронь «refunded» болады.
// Қайсы да бір қадам қате болса, ROLLBACK — ештеңе өзгермейді.
const REFUND_REASONS = ['Жоспарым өзгерді', 'Ауырып қалдым', 'Қате сеанс не орын таңдадым', 'Уақыты сәйкес келмеді', 'Фильмді көргім келмейді', 'Басқа'];
app.post('/api/my/bookings/:id/refund', requireUser, safe(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Бронь ID қате.' });
  // Карта нөмірі базаға ЖАЗЫЛМАЙДЫ: тек соңғы 4 цифр сақталады.
  const cardDigits = String(req.body.card || '').replace(/\D/g, '');
  const reason = clean(req.body.reason), comment = clean(req.body.comment).slice(0, 300);
  if (cardDigits.length < 13 || cardDigits.length > 19) return res.status(400).json({ error: 'Қайтарылатын карта нөмірін толық енгізіңіз (16 цифр).' });
  if (!REFUND_REASONS.includes(reason)) return res.status(400).json({ error: 'Қайтару себебін таңдаңыз.' });
  if (reason === 'Басқа' && comment.length < 3) return res.status(400).json({ error: 'Себебін қысқаша жазыңыз.' });
  const last4 = cardDigits.slice(-4);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(`SELECT b.id,b.total,b.status,
        ((s.show_date + s.show_time) AT TIME ZONE 'Asia/Almaty' > NOW() + INTERVAL '60 minutes') AS can_refund
      FROM bookings b JOIN showtimes s ON s.id=b.showtime_id
      WHERE b.id=$1 AND b.user_id=$2 FOR UPDATE OF b`, [id, req.user.id]);
    if (!found.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Бронь табылмады.' }); }
    const b = found.rows[0];
    if (b.status === 'refunded') { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Бұл билет бұрын қайтарылған.' }); }
    if (!b.can_refund) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Сеанс басталуына 1 сағаттан аз қалды (немесе сеанс өтіп кетті) — билетті қайтаруға болмайды.' }); }
    const freed = await client.query('DELETE FROM booked_seats WHERE booking_id=$1 RETURNING seat_number', [id]);
    await client.query(`UPDATE bookings SET status='refunded', refund_amount=total, refunded_at=NOW(), refunded_seats=$2,
        refund_card_last4=$3, refund_reason=$4, refund_comment=$5 WHERE id=$1`,
      [id, freed.rows.map(r => r.seat_number).sort((a, c) => a - c), last4, reason, comment || null]);
    await client.query('COMMIT');
    res.json({ ok: true, refunded: Number(b.total), seats: freed.rowCount, card_last4: last4 });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw err;
  } finally { client.release(); }
}));

// Фильмге рейтинг қою (1–5 жұлдыз)
app.post('/api/movies/:id/rate', requireUser, safe(async (req, res) => {
  const movieId = Number(req.params.id), score = Number(req.body.score);
  if (!Number.isInteger(movieId) || movieId < 1 || !Number.isInteger(score) || score < 1 || score > 5)
    return res.status(400).json({ error: 'Бағаны 1-ден 5-ке дейін таңдаңыз.' });
  await pool.query(`INSERT INTO movie_ratings(movie_id,user_id,score) VALUES($1,$2,$3)
    ON CONFLICT (movie_id,user_id) DO UPDATE SET score=EXCLUDED.score, updated_at=NOW()`, [movieId, req.user.id, score]);
  const st = await pool.query('SELECT ROUND(AVG(score)::numeric,1)::float AS avg_rating, COUNT(*)::int AS votes FROM movie_ratings WHERE movie_id=$1', [movieId]);
  res.json({ ...st.rows[0], my_score: score });
}));

app.post('/api/contact', safe(async (req, res) => {
  const fullName = clean(req.body.full_name), email = clean(req.body.email), message = clean(req.body.message);
  if (fullName.length < 2 || fullName.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 10 || message.length > 2000)
    return res.status(400).json({ error: 'Аты-жөніңізді, email және кемінде 10 таңбалы хабарлама жазыңыз.' });
  await pool.query('INSERT INTO contact_messages(full_name,email,message) VALUES($1,$2,$3)', [fullName,email,message]);
  res.status(201).json({ message: 'Хабарлама базаға сақталды. Рақмет!' });
}));

// ӘКІМШІ: оқу жобасына арналған қарапайым кіру (нақты төлем немесе ашық хостинг жоқ).
const sessions = new Map();
const adminPassword = process.env.ADMIN_PASSWORD || '';
app.post('/api/admin/login', (req, res) => {
  if (!adminPassword || clean(req.body.password) !== adminPassword)
    return res.status(401).json({ error: 'Әкімші құпиясөзі қате немесе .env ішінде орнатылмаған.' });
  const token = randomBytes(24).toString('hex');
  sessions.set(token, Date.now() + 8 * 60 * 60 * 1000);
  res.json({ token });
});
function requireAdmin(req, res, next) {
  const token = clean(req.headers['x-admin-token']);
  const expires = sessions.get(token);
  if (!expires || expires < Date.now()) {
    sessions.delete(token);
    return res.status(401).json({ error: 'Әкімші ретінде кіріңіз.' });
  }
  next();
}
app.post('/api/admin/logout', requireAdmin, (req, res) => {
  sessions.delete(clean(req.headers['x-admin-token']));
  res.json({ ok: true });
});
app.get('/api/admin/dashboard', requireAdmin, safe(async (req, res) => {
  const summary = await pool.query(`SELECT
   (SELECT COUNT(*)::int FROM movies) AS movies,
   (SELECT COUNT(*)::int FROM showtimes WHERE show_date >= CURRENT_DATE) AS upcoming,
   (SELECT COUNT(*)::int FROM bookings WHERE status='paid') AS bookings,
   (SELECT COALESCE(SUM(total),0)::bigint FROM bookings WHERE status='paid') AS revenue,
   (SELECT COALESCE(SUM(refund_amount),0)::bigint FROM bookings WHERE status='refunded') AS refunded,
   (SELECT COUNT(*)::int FROM booked_seats) AS tickets,
   (SELECT COUNT(*)::int FROM contact_messages) AS messages,
   (SELECT COUNT(*)::int FROM users) AS users,
   (SELECT COUNT(*)::int FROM movie_ratings) AS ratings`);
  const bookings = await pool.query(`SELECT b.id,b.code,b.full_name,b.phone,b.total,b.created_at,b.status,b.refund_amount,b.refund_card_last4,b.refund_reason,b.refund_comment,m.title,u.email AS user_email,
     (SELECT COALESCE(json_agg(json_build_object('name',sn.name,'emoji',sn.emoji,'qty',bsn.quantity,'price',bsn.unit_price) ORDER BY sn.id),'[]'::json)
       FROM booking_snacks bsn JOIN snacks sn ON sn.id=bsn.snack_id WHERE bsn.booking_id=b.id) AS snacks,
     TO_CHAR(s.show_date,'YYYY-MM-DD') AS show_date,TO_CHAR(s.show_time,'HH24:MI') AS show_time,
     COALESCE((SELECT ARRAY_AGG(x.seat_number ORDER BY x.seat_number) FROM booked_seats x WHERE x.booking_id=b.id), b.refunded_seats, '{}'::int[]) AS seats
     FROM bookings b JOIN showtimes s ON s.id=b.showtime_id JOIN movies m ON m.id=s.movie_id
     LEFT JOIN users u ON u.id=b.user_id
     ORDER BY b.id DESC LIMIT 100`);
  const fill = await pool.query(`SELECT s.id,m.title,h.name AS hall_name,h.capacity,
     TO_CHAR(s.show_date,'YYYY-MM-DD') AS show_date,TO_CHAR(s.show_time,'HH24:MI') AS show_time,
     COUNT(bs.id)::int AS sold
     FROM showtimes s JOIN movies m ON m.id=s.movie_id JOIN halls h ON h.id=s.hall_id
     LEFT JOIN booked_seats bs ON bs.showtime_id=s.id
     WHERE s.show_date >= CURRENT_DATE AND m.now_showing
     GROUP BY s.id,m.title,h.name,h.capacity
     HAVING COUNT(bs.id) > 0
     ORDER BY s.show_date, s.show_time LIMIT 60`);
  const ratings = await pool.query(`SELECT m.title, ROUND(AVG(r.score)::numeric,1)::float AS avg, COUNT(*)::int AS votes
     FROM movie_ratings r JOIN movies m ON m.id=r.movie_id GROUP BY m.id ORDER BY avg DESC, votes DESC LIMIT 15`);
  const messages = await pool.query('SELECT * FROM contact_messages ORDER BY id DESC LIMIT 25');
  res.json({ summary: summary.rows[0], bookings: bookings.rows, messages: messages.rows, fill: fill.rows, ratings: ratings.rows });
}));
app.post('/api/admin/movies', requireAdmin, safe(async (req, res) => {
  const { title, genre, duration, age_rating, description } = req.body;
  const country = clean(req.body.country) || 'Қазақстан';
  const posterUrl = /^(https?:\/\/|\/posters\/)/.test(clean(req.body.poster_url)) ? clean(req.body.poster_url) : null;
  const year = Number(req.body.release_year) || new Date().getFullYear();
  if (clean(title).length < 2 || clean(genre).length < 2 ||
      !Number.isInteger(Number(duration)) || Number(duration) < 30 || Number(duration) > 300 ||
      clean(description).length < 10)
    return res.status(400).json({ error: 'Фильм атауы, жанры, ұзақтығы және сипаттамасын толтырыңыз.' });
  const db = await pool.query(`INSERT INTO movies(title,genre,duration,age_rating,description,poster_slug,rating,country,release_year,poster_url)
   VALUES($1,$2,$3,$4,$5,'default',0,$6,$7,$8) RETURNING *`,
   [clean(title), clean(genre), Number(duration), clean(age_rating) || '12+', clean(description), country, year, posterUrl]);
  res.status(201).json(db.rows[0]);
}));
app.post('/api/admin/showtimes', requireAdmin, safe(async (req, res) => {
  const movie = Number(req.body.movie_id), hall = Number(req.body.hall_id), price = Number(req.body.price);
  const date = clean(req.body.show_date), time = clean(req.body.show_time);
  if (![movie,hall,price].every(Number.isInteger) || movie < 1 || hall < 1 || price < 500 || price > 100000 ||
      !validDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    return res.status(400).json({ error: 'Фильм, зал, күн, уақыт және баға енгізіңіз.' });
  const db = await pool.query(`INSERT INTO showtimes(movie_id,hall_id,show_date,show_time,price)
   VALUES($1,$2,$3,$4,$5) RETURNING id`, [movie,hall,date,time,price]);
  res.status(201).json(db.rows[0]);
}));
app.delete('/api/admin/bookings/:id', requireAdmin, safe(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Бронь ID қате.' });
  const db = await pool.query('DELETE FROM bookings WHERE id=$1 RETURNING id', [id]);
  if (!db.rows.length) return res.status(404).json({ error: 'Бронь табылмады.' });
  res.json({ ok: true });
}));

/// ЖУРНАЛҒА ӨЗГЕРТКЕН АДАМДЫ ЖАЗУ
async function inventoryQuery(actor, sql, values) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    await client.query(
      "SELECT set_config('app.actor', $1, true)",
      [actor]
    );

    const result = await client.query(sql, values);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Қойма мен журналды алу
app.get('/api/admin/journal', requireAdmin, safe(async (req, res) => {
  const products = await pool.query(
    'SELECT * FROM inventory ORDER BY id'
  );

  const history = await pool.query(
    'SELECT * FROM inventory_log ORDER BY id DESC LIMIT 200'
  );

  res.json({
    products: products.rows,
    history: history.rows
  });
}));

// Жаңа өнім қосу
app.post('/api/admin/inventory', requireAdmin, safe(async (req, res) => {
  const product = clean(req.body.product_name);
  const quantity = Number(req.body.quantity);
  const actor = clean(req.body.actor);

  if (product.length < 2 || actor.length < 2 ||
      !Number.isInteger(quantity)) {
    return res.status(400).json({
      error: 'Өнімді, санын және атыңызды дұрыс енгізіңіз.'
    });
  }

  const result = await inventoryQuery(
    actor,
    'INSERT INTO inventory(product_name, quantity) VALUES($1, $2) RETURNING *',
    [product, quantity]
  );

  res.status(201).json(result.rows[0]);
}));

// Өнім санын өзгерту
app.patch('/api/admin/inventory/:id', requireAdmin, safe(async (req, res) => {
  const id = Number(req.params.id);
  const quantity = Number(req.body.quantity);
  const actor = clean(req.body.actor);

  if (!Number.isInteger(id) || id < 1 ||
      !Number.isInteger(quantity) || actor.length < 2) {
    return res.status(400).json({ error: 'Мәліметтер қате.' });
  }

  const result = await inventoryQuery(
    actor,
    'UPDATE inventory SET quantity=$1 WHERE id=$2 RETURNING *',
    [quantity, id]
  );

  if (!result.rows.length) {
    return res.status(404).json({ error: 'Өнім табылмады.' });
  }

  res.json(result.rows[0]);
}));

// Өнімді өшіру
app.delete('/api/admin/inventory/:id', requireAdmin, safe(async (req, res) => {
  const id = Number(req.params.id);
  const actor = clean(req.body.actor);

  if (!Number.isInteger(id) || id < 1 || actor.length < 2) {
    return res.status(400).json({ error: 'Мәліметтер қате.' });
  }

  const result = await inventoryQuery(
    actor,
    'DELETE FROM inventory WHERE id=$1 RETURNING id',
    [id]
  );

  if (!result.rows.length) {
    return res.status(404).json({ error: 'Өнім табылмады.' });
  }

  res.json({ ok: true });
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Мұндай API жоқ.' }));
app.use((err, req, res, next) => {
  console.error('Server error:', err.message);
  if (err.code === 'P0001')
  return res.status(400).json({ error: err.message });
  if (err.code === 'P0001')
  return res.status(400).json({ error: err.message });
  if (err.code === '23505') return res.status(409).json({ error: 'Мұндай мәлімет бұрын енгізілген немесе осы залдың уақыты бос емес.' });
  if (err.code === '23503') return res.status(400).json({ error: 'Көрсетілген фильм немесе зал табылмады.' });
  if (err.code === '42703') return res.status(503).json({ error: 'Базада жаңа бағандар жоқ. pgAdmin ішінде жаңа database.sql файлын орындаңыз.' });
  if (err.code === '42P01') return res.status(503).json({ error: 'Кестелер жоқ. pgAdmin ішінде database.sql файлын орындаңыз.' });
  res.status(500).json({ error: 'Серверде қате шықты. PostgreSQL байланысын тексеріңіз.' });
});

app.listen(PORT, () => {
  console.log(`\n🎬 КИНО ТЕАТР: http://localhost:${PORT}`);
  console.log('PostgreSQL үшін .env файлын тексеріңіз.\n');
});


