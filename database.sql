
CREATE TABLE IF NOT EXISTS movies (
  id SERIAL PRIMARY KEY,
  title VARCHAR(150) NOT NULL UNIQUE,
  genre VARCHAR(60) NOT NULL,
  duration INT NOT NULL CHECK (duration BETWEEN 30 AND 300),
  age_rating VARCHAR(10) NOT NULL DEFAULT '12+',
  rating NUMERIC(3,1) NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 10),
  description TEXT NOT NULL,
  poster_slug VARCHAR(80) NOT NULL DEFAULT 'default',
  featured BOOLEAN NOT NULL DEFAULT FALSE
);
-- Жаңа бағандар (ескі кестеге қосылады)
ALTER TABLE movies ADD COLUMN IF NOT EXISTS country VARCHAR(80) NOT NULL DEFAULT 'Қазақстан';
ALTER TABLE movies ADD COLUMN IF NOT EXISTS release_year INT NOT NULL DEFAULT 2026;
ALTER TABLE movies ADD COLUMN IF NOT EXISTS now_showing BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE movies ALTER COLUMN poster_slug TYPE VARCHAR(80);
-- Нақты афиша суретінің интернеттегі сілтемесі (бос болса, сайттың өз суреті көрсетіледі)
ALTER TABLE movies ADD COLUMN IF NOT EXISTS poster_url TEXT;

CREATE TABLE IF NOT EXISTS halls (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  capacity INT NOT NULL CHECK (capacity BETWEEN 1 AND 400),
  description VARCHAR(200) NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS showtimes (
  id SERIAL PRIMARY KEY,
  movie_id INT NOT NULL REFERENCES movies(id),
  hall_id INT NOT NULL REFERENCES halls(id),
  show_date DATE NOT NULL,
  show_time TIME NOT NULL,
  price INT NOT NULL CHECK (price > 0),
  UNIQUE (movie_id, hall_id, show_date, show_time),
  UNIQUE (hall_id, show_date, show_time)
);

-- Пайдаланушылар (тіркелгі)
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(140) NOT NULL,
  phone VARCHAR(25) NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS bookings (
  id SERIAL PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  showtime_id INT NOT NULL REFERENCES showtimes(id),
  full_name VARCHAR(100) NOT NULL,
  phone VARCHAR(25) NOT NULL,
  email VARCHAR(140),
  total INT NOT NULL CHECK (total > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Броньды кім жасады (кіріп жасаса) — сатып алу тарихы үшін
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS user_id INT REFERENCES users(id) ON DELETE SET NULL;
-- 💸 Ақшаны қайтару (refund): статус, қайтарылған сома, уақыты және босатылған орындар
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'paid' CHECK (status IN ('paid','refunded'));
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_amount INT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refunded_seats INT[];
-- Қайда және неге қайтарылды (карта нөмірінің тек соңғы 4 цифры сақталады)
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_card_last4 CHAR(4);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_reason VARCHAR(60);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_comment VARCHAR(300);

CREATE TABLE IF NOT EXISTS booked_seats (
  id SERIAL PRIMARY KEY,
  booking_id INT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  showtime_id INT NOT NULL REFERENCES showtimes(id),
  seat_number INT NOT NULL CHECK (seat_number BETWEEN 1 AND 400),
  UNIQUE (showtime_id, seat_number)
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(140) NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Пайдаланушылар қоятын рейтинг (1–5 жұлдыз). Бір адам бір фильмге бір баға.
CREATE TABLE IF NOT EXISTS movie_ratings (
  id SERIAL PRIMARY KEY,
  movie_id INT NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score SMALLINT NOT NULL CHECK (score BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (movie_id, user_id)
);

-- 🍿 Попкорн, сусын және басқа тағамдар
CREATE TABLE IF NOT EXISTS snacks (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  emoji VARCHAR(8) NOT NULL DEFAULT '🍿',
  price INT NOT NULL CHECK (price > 0),
  active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS booking_snacks (
  id SERIAL PRIMARY KEY,
  booking_id INT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  snack_id INT NOT NULL REFERENCES snacks(id),
  quantity INT NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  unit_price INT NOT NULL CHECK (unit_price > 0),
  UNIQUE (booking_id, snack_id)
);
INSERT INTO snacks (name, emoji, price) VALUES
('Попкорн кішкентай', '🍿', 1500),
('Попкорн орташа', '🍿', 2200),
('Попкорн үлкен', '🍿', 3000),
('Кола 0.5 л', '🥤', 1200),
('Кола 1 л', '🥤', 1800),
('Фанта 0.5 л', '🥤', 1200),
('Су 0.5 л', '💧', 600),
('Начос', '🧀', 1800),
('Комбо: попкорн + кола', '🎁', 3200)
ON CONFLICT (name) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_showtimes_date ON showtimes(show_date);
CREATE INDEX IF NOT EXISTS idx_bookings_phone ON bookings(phone);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);
CREATE INDEX IF NOT EXISTS idx_booked_seats_show ON booked_seats(showtime_id);
CREATE INDEX IF NOT EXISTS idx_ratings_movie ON movie_ratings(movie_id);

INSERT INTO halls (name, capacity, description) VALUES
('Grand Hall', 400, '20 қатар, әр қатарда 20 орын • үлкен экран'),
('Comfort Hall', 240, '12 қатар, әр қатарда 20 орын • жайлы креслолар'),
('Family Hall', 160, '8 қатар, әр қатарда 20 орын • отбасылық зал')
ON CONFLICT (name) DO NOTHING;

-- Ескі ойдан құралған 18 фильм каталогтан жасырылады (өшірілмейді, бұрынғы билеттер сақталады).
UPDATE movies SET now_showing = FALSE WHERE title IN ('Жұлдыздар жолы','Соңғы қоңырау','Құпия қала','Арманға жол','Түнгі сапар','Күзгі кездесу','Көкжиек','Уақыт кілті','Орман сыры','Жеңіс сәті','Бір күн','Ай сәулесі','Құмдағы із','Теңіз дауысы','Болашақ қаласы','Күлкі керуені','Шыңға қарай','Балалық әлем');

-- Бұрын «Burkitshi» деп қосылған болса, қазақша атауға ауыстырамыз
UPDATE movies SET title = 'Бүркітші', genre = 'Триллер' WHERE title = 'Burkitshi';

-- Қазақстан кинотеатрларындағы қазіргі фильмдер (Киноафиша тізімі бойынша).
-- Ұзақтығы мен жас шектеуі шамамен берілген — қажет болса pgAdmin-де немесе әкімші панелінде түзетіңіз.
INSERT INTO movies (title, genre, duration, age_rating, rating, description, poster_slug, featured, country, release_year, now_showing) VALUES
('Голодные игры: Рассвет жатвы','Экшн',150,'16+',0,'Экшн • АҚШ, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','golodnye-igry-rassvet-zhatvy',FALSE,'АҚШ',2026,TRUE),
('Одиссея','Шытырман',165,'12+',0,'Шытырман • АҚШ, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','odisseya',FALSE,'АҚШ',2026,TRUE),
('Майкл','Биография',130,'12+',0,'Биография • АҚШ, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','maykl',FALSE,'АҚШ',2026,TRUE),
('История игрушек 5','Анимация',100,'0+',0,'Анимация • АҚШ, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','istoriya-igrushek-5',FALSE,'АҚШ',2026,TRUE),
('Моана','Отбасылық',105,'6+',0,'Отбасылық • АҚШ, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','moana',FALSE,'АҚШ',2026,TRUE),
('Практическая магия 2','Романтика',115,'12+',0,'Романтика • АҚШ, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','prakticheskaya-magiya-2',FALSE,'АҚШ',2026,TRUE),
('Вышка 2','Шытырман',110,'16+',0,'Шытырман • АҚШ, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','vyshka-2',FALSE,'АҚШ',2026,TRUE),
('Астрал 6: Они уже здесь','Қорқынышты',105,'16+',0,'Қорқынышты • Ұлыбритания, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','astral-6-oni-uzhe-zdes',FALSE,'Ұлыбритания',2026,TRUE),
('Крушение рейса','Триллер',110,'16+',0,'Триллер • АҚШ / Испания, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','krushenie-reysa',FALSE,'АҚШ / Испания',2026,TRUE),
('Закулисье реальности','Қорқынышты',100,'16+',0,'Қорқынышты • АҚШ, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','zakulise-realnosti',FALSE,'АҚШ',2026,TRUE),
('Очень страшное кино 6','Комедия',95,'16+',0,'Комедия • АҚШ, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','ochen-strashnoe-kino-6',FALSE,'АҚШ',2026,TRUE),
('Мумия','Қорқынышты',115,'16+',0,'Қорқынышты • АҚШ, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','mumiya',FALSE,'АҚШ',2026,TRUE),
('Надежда','Триллер',120,'16+',0,'Триллер • Оңтүстік Корея, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','nadezhda',FALSE,'Оңтүстік Корея',2026,TRUE),
('Холоп 3','Комедия',115,'12+',0,'Комедия • Ресей, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','kholop-3',FALSE,'Ресей',2026,TRUE),
('Почтальон победы','Драма',120,'12+',0,'Драма • Ресей / Қазақстан / Беларусь, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','pochtalon-pobedy',FALSE,'Ресей / Қазақстан / Беларусь',2026,TRUE),
('Темірлан','Экшн',107,'16+',0,'Экшн • Қазақстан / Өзбекстан / АҚШ, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','temirlan',TRUE,'Қазақстан / Өзбекстан / АҚШ',2026,TRUE),
('Фамилия','Драма',115,'16+',0,'Драма • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','familiya',TRUE,'Қазақстан',2026,TRUE),
('38 соңғы нүкте','Апат',120,'12+',0,'Апат • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','38-songy-nukte',TRUE,'Қазақстан',2026,TRUE),
('14 күн','Комедия',100,'12+',0,'Комедия • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','14-kun',FALSE,'Қазақстан',2026,TRUE),
('Заманback 2','Комедия',105,'12+',0,'Комедия • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','zamanback-2',FALSE,'Қазақстан',2026,TRUE),
('Таптым-ау сені 3','Комедия',100,'12+',0,'Комедия • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','taptym-au-seni-3',FALSE,'Қазақстан',2026,TRUE),
('Mangyshlaq express. Пойыздағы паника','Комедия',100,'12+',0,'Комедия • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','mangyshlaq-express-poyyzdagy-panika',FALSE,'Қазақстан',2026,TRUE),
('Мальчишник vs Девичник: Соңғы түн','Комедия',100,'16+',0,'Комедия • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','malchishnik-vs-devichnik-songy-tun',FALSE,'Қазақстан',2026,TRUE),
('1+3','Комедия',100,'12+',0,'Комедия • Қазақстан / Өзбекстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','1-3',FALSE,'Қазақстан / Өзбекстан',2026,TRUE),
('Kesu','Экшн',105,'16+',0,'Экшн • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','kesu',FALSE,'Қазақстан',2026,TRUE),
('Свет мой','Драма',110,'12+',0,'Драма • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','svet-moy',FALSE,'Қазақстан',2026,TRUE),
('Живи для меня','Драма',110,'12+',0,'Драма • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','zhivi-dlya-menya',FALSE,'Қазақстан',2026,TRUE),
('Qara','Драма',110,'16+',0,'Драма • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','qara',FALSE,'Қазақстан',2026,TRUE),
('Бүркітші','Триллер',110,'16+',0,'Триллер • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','burkitshi',TRUE,'Қазақстан',2026,TRUE),
('Гипноз','Отандық кино',100,'16+',0,'Отандық кино • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','gipnoz',FALSE,'Қазақстан',2026,TRUE),
('Билет из рая','Отандық кино',100,'12+',0,'Отандық кино • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','bilet-iz-raya',FALSE,'Қазақстан',2026,TRUE),
('Әбіл','Отандық кино',100,'12+',0,'Отандық кино • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','abil',FALSE,'Қазақстан',2026,TRUE),
('Осенний бриз','Отандық кино',100,'12+',0,'Отандық кино • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','osenniy-briz',FALSE,'Қазақстан',2026,TRUE),
('Құт','Отандық кино',100,'12+',0,'Отандық кино • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','qut',FALSE,'Қазақстан',2026,TRUE),
('Мүшел жас','Отандық кино',100,'12+',0,'Отандық кино • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','mushel-zhas',FALSE,'Қазақстан',2026,TRUE),
('Пряники для её отца, моего прадеда, её деда','Деректі',90,'12+',0,'Деректі • Қазақстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','pryaniki-dlya-ee-ottsa-moego-pradeda-ee-deda',FALSE,'Қазақстан',2026,TRUE),
('Ангел','Драма',105,'12+',0,'Драма • Қазақстан, 2025. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','angel',FALSE,'Қазақстан',2025,TRUE),
('Нелегал. Через Мексику','Драма',105,'16+',0,'Драма • Қырғызстан, 2026. Сеансты таңдап, залдан өз орныңызды онлайн броньдаңыз.','nelegal-cherez-meksiku',FALSE,'Қырғызстан',2026,TRUE)
ON CONFLICT (title) DO NOTHING;

-- Басты (hero) фильмдер — қазақстандық
UPDATE movies SET featured = (title IN ('Темірлан','Фамилия','38 соңғы нүкте','Бүркітші'))
WHERE title IN ('Голодные игры: Рассвет жатвы',
  'Одиссея',
  'Майкл',
  'История игрушек 5',
  'Моана',
  'Практическая магия 2',
  'Вышка 2',
  'Астрал 6: Они уже здесь',
  'Крушение рейса',
  'Закулисье реальности',
  'Очень страшное кино 6',
  'Мумия',
  'Надежда',
  'Холоп 3',
  'Почтальон победы',
  'Темірлан',
  'Фамилия',
  '38 соңғы нүкте',
  '14 күн',
  'Заманback 2',
  'Таптым-ау сені 3',
  'Mangyshlaq express. Пойыздағы паника',
  'Мальчишник vs Девичник: Соңғы түн',
  '1+3',
  'Kesu',
  'Свет мой',
  'Живи для меня',
  'Qara',
  'Бүркітші',
  'Гипноз',
  'Билет из рая',
  'Әбіл',
  'Осенний бриз',
  'Құт',
  'Мүшел жас',
  'Пряники для её отца, моего прадеда, её деда',
  'Ангел',
  'Нелегал. Через Мексику');

-- Келешектегі, броньсыз сеанстарды тазалаймыз (жаңа фильмдерге орын босасын).
-- Бронь бар сеанстар ЖОЙЫЛМАЙДЫ.
DELETE FROM showtimes s
WHERE s.show_date >= CURRENT_DATE
  AND s.movie_id IN (SELECT id FROM movies WHERE now_showing = FALSE OR title IN ('Голодные игры: Рассвет жатвы',
  'Одиссея',
  'Майкл',
  'История игрушек 5',
  'Моана',
  'Практическая магия 2',
  'Вышка 2',
  'Астрал 6: Они уже здесь',
  'Крушение рейса',
  'Закулисье реальности',
  'Очень страшное кино 6',
  'Мумия',
  'Надежда',
  'Холоп 3',
  'Почтальон победы',
  'Темірлан',
  'Фамилия',
  '38 соңғы нүкте',
  '14 күн',
  'Заманback 2',
  'Таптым-ау сені 3',
  'Mangyshlaq express. Пойыздағы паника',
  'Мальчишник vs Девичник: Соңғы түн',
  '1+3',
  'Kesu',
  'Свет мой',
  'Живи для меня',
  'Qara',
  'Бүркітші',
  'Гипноз',
  'Билет из рая',
  'Әбіл',
  'Осенний бриз',
  'Құт',
  'Мүшел жас',
  'Пряники для её отца, моего прадеда, её деда',
  'Ангел',
  'Нелегал. Через Мексику'))
  AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.showtime_id = s.id);

-- Келесі 21 күнге сеанстар: күніне 18 сеанс (3 зал × 6 уақыт). Фильмдер күн сайын айналып ауысады.
WITH list AS (
  SELECT id, (ROW_NUMBER() OVER (ORDER BY id) - 1)::int AS idx
  FROM movies
  WHERE now_showing = TRUE AND title IN (
  'Голодные игры: Рассвет жатвы',
  'Одиссея',
  'Майкл',
  'История игрушек 5',
  'Моана',
  'Практическая магия 2',
  'Вышка 2',
  'Астрал 6: Они уже здесь',
  'Крушение рейса',
  'Закулисье реальности',
  'Очень страшное кино 6',
  'Мумия',
  'Надежда',
  'Холоп 3',
  'Почтальон победы',
  'Темірлан',
  'Фамилия',
  '38 соңғы нүкте',
  '14 күн',
  'Заманback 2',
  'Таптым-ау сені 3',
  'Mangyshlaq express. Пойыздағы паника',
  'Мальчишник vs Девичник: Соңғы түн',
  '1+3',
  'Kesu',
  'Свет мой',
  'Живи для меня',
  'Qara',
  'Бүркітші',
  'Гипноз',
  'Билет из рая',
  'Әбіл',
  'Осенний бриз',
  'Құт',
  'Мүшел жас',
  'Пряники для её отца, моего прадеда, её деда',
  'Ангел',
  'Нелегал. Через Мексику'
  )
), n AS (SELECT COUNT(*)::int AS cnt FROM list),
slots AS (
  SELECT d AS day, h AS hall_no, s AS slot_no
  FROM generate_series(0,20) d, generate_series(0,2) h, generate_series(0,5) s
)
INSERT INTO showtimes(movie_id, hall_id, show_date, show_time, price)
SELECT l.id,
       (SELECT id FROM halls WHERE name = (ARRAY['Grand Hall','Comfort Hall','Family Hall'])[sl.hall_no + 1]),
       CURRENT_DATE + sl.day,
       (ARRAY[TIME '10:00',TIME '12:30',TIME '15:00',TIME '17:30',TIME '20:00',TIME '22:30'])[sl.slot_no + 1],
       (ARRAY[3500,3000,2500])[sl.hall_no + 1]
FROM slots sl CROSS JOIN n
JOIN list l ON l.idx = (sl.day * 7 + sl.hall_no * 6 + sl.slot_no) % n.cnt
ON CONFLICT DO NOTHING;

-- Тексеру:
-- SELECT COUNT(*) FROM movies WHERE now_showing;
-- Афишаны қолмен қою: UPDATE movies SET poster_url = 'https://.../poster.jpg' WHERE title = 'Фамилия';
-- SELECT COUNT(*) FROM showtimes WHERE show_date >= CURRENT_DATE;
