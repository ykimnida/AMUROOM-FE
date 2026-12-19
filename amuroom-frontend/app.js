const express = require('express');
const axios = require('axios');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const multer = require('multer');
const FormData = require('form-data');
const path = require('path');

const app = express();
const API = process.env.API_BASE || 'http://localhost:8080/api/v1';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const safeGet = async (url, fallback) => {
  try {
    const { data } = await axios.get(`${API}${url}`, { timeout: 2000 });
    return data;
  } catch (_) {
    return fallback;
  }
};

// 방문 기록 집계 -> POST /api/v1/visits
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/auth')) {
    let vid = req.cookies.amuroom_vid;
    if (!vid) {
      vid = crypto.randomUUID();
      res.cookie('amuroom_vid', vid, { httpOnly: true, maxAge: 2592000000 });
    }
    axios.post(`${API}/visits`, {
      userId: req.cookies.amuroom_uid ? Number(req.cookies.amuroom_uid) : null,
      path: req.path,
      visitorKey: vid
    }).catch(() => {});
  }
  res.locals.apiBase = API;
  res.locals.uid = req.cookies.amuroom_uid ? Number(req.cookies.amuroom_uid) : 1;
  next();
});

// 1. 메인 -> GET /api/v1/main
app.get('/', async (req, res) => {
  const main = await safeGet('/main', {
    greeting: '오늘 하루 수고 많으신 당신, 반갑습니다.',
    latestMonologue: null,
    latestChat: null,
    randomNote: null
  });
  res.render('index', { main });
});

// 수고 메모 등록 -> POST /api/v1/notes
app.post('/notes', async (req, res) => {
  await axios.post(`${API}/notes`, { content: req.body.content }).catch(() => {});
  res.redirect('/');
});

// 2. 커뮤니티 목록 -> GET /api/v1/posts
app.get('/community/:type', async (req, res) => {
  const type = req.params.type.toUpperCase();
  const posts = await safeGet(`/posts?category=${type}`, []);
  res.render('community', { type, posts });
});

// 2. 커뮤니티 글쓰기 -> POST /api/v1/uploads/images, POST /api/v1/posts
app.post('/community/:type', upload.array('images', 6), async (req, res) => {
  const type = req.params.type.toUpperCase();
  let images = [];
  if (req.files && req.files.length) {
    const form = new FormData();
    req.files.forEach((f) => form.append('files', f.buffer, { filename: f.originalname, contentType: f.mimetype }));
    const up = await axios.post(`${API}/uploads/images`, form, { headers: form.getHeaders() }).catch(() => ({ data: [] }));
    images = up.data || [];
  }
  await axios.post(`${API}/posts`, {
    userId: res.locals.uid,
    category: type,
    title: req.body.title,
    content: req.body.content,
    allowReply: type !== 'MONOLOGUE',
    images
  }).catch(() => {});
  res.redirect(`/community/${req.params.type}`);
});

// 3. 상담·정신의학과 -> GET /api/v1/counselors
app.get('/counselors', async (req, res) => {
  const specialty = (req.query.specialty || 'ALL').toUpperCase();
  const counselors = await safeGet(`/counselors?specialty=${specialty}`, []);
  res.render('counselors', { specialty, counselors });
});

// 4 & 5. 워크숍·모임 + 지도 -> GET /api/v1/workshops
app.get('/workshops', async (req, res) => {
  const workshops = await safeGet('/workshops', []);
  const places = [
    { name: '아무룸 북토크 라운지', lat: 37.4846, lng: 126.7945, desc: '대면 모임 공간' },
    { name: '연계 상담센터', lat: 37.498, lng: 126.783, desc: '심리·트라우마 기관' }
  ];
  res.render('workshops', { workshops, places });
});

// 6. 상품 구매 -> GET /api/v1/products
app.get('/store', async (req, res) => {
  const products = await safeGet('/products', []);
  res.render('store', { products });
});

// 7. 휴식 게시판 & 소식 -> GET /api/v1/posts
app.get('/lounge', async (req, res) => {
  const section = (req.query.section || 'NEWS').toUpperCase();
  const posts = await safeGet(`/posts?category=${section}`, []);
  res.render('lounge', { section, posts });
});

// 8. 마이페이지 -> GET /api/v1/users/{id}, GET /api/v1/users/{id}/stats
app.get('/mypage', async (req, res) => {
  const uid = res.locals.uid;
  const profile = await safeGet(`/users/${uid}`, {
    id: uid, name: '', nickname: '', gender: '', birthDate: '', phone: '', phoneVerified: false
  });
  const stats = await safeGet(`/users/${uid}/stats`, { postCount: 0, totalVisits: 0, todayVisits: 0 });
  res.render('mypage', { profile, stats });
});

// 소셜 간편 가입 (연락처 제외) -> POST /api/v1/auth/social
app.post('/auth/social', async (req, res) => {
  const { provider, name, nickname, gender, birthDate } = req.body;
  const { data } = await axios.post(`${API}/auth/social`, { provider, name, nickname, gender, birthDate })
    .catch(() => ({ data: { id: 1 } }));
  res.cookie('amuroom_uid', data.id, { httpOnly: true });
  res.redirect('/mypage');
});

// 프로필 수정 -> PUT /api/v1/users/{id}
app.post('/mypage/profile', async (req, res) => {
  const uid = res.locals.uid;
  await axios.put(`${API}/users/${uid}`, req.body).catch(() => {});
  res.redirect('/mypage');
});

// 마이페이지 연락처 인증 -> POST /api/v1/users/{id}/phone-verify
app.post('/mypage/phone-verify', async (req, res) => {
  const uid = res.locals.uid;
  await axios.post(`${API}/users/${uid}/phone-verify`, { phone: req.body.phone, code: req.body.code }).catch(() => {});
  res.redirect('/mypage');
});

app.listen(3000, () => console.log('Frontend: http://localhost:3000'));