// 자연어 앨범 (/api/album) · 앨범 제안 (/api/suggest)
import { ask } from './openai.js';
import { TEXT_DENSE } from './analyze.js';
import { slimPhoto, MAX_DB, AI_DB, lexWords } from './photos.js';

// AI 대화형 앨범: 자연어 요청에 맞는 사진을 DB에서 모두 고르고, 카테고리도 하나 추천한다
const DEFAULT_CATS = [
  { id: 'memories', label: '추억', hint: '여행, 가족, 친구, 일상, 기념일' },
  { id: 'inspiration', label: '취향', hint: '네일, 패션, 쇼핑, 위시리스트, 개인적인 디자인 레퍼런스' },
  { id: 'projects', label: '작업', hint: '업무 자료, 과제, 디자인 및 프로젝트 레퍼런스' },
];
const cleanCats = raw => {
  const list = (Array.isArray(raw) ? raw : []).slice(0, 20)
    .map(c => ({ id: String(c?.id || '').slice(0, 40), label: String(c?.label || '').slice(0, 20), hint: String(c?.hint || '').slice(0, 80) }))
    .filter(c => c.id && c.label);
  return list.length ? list : DEFAULT_CATS;
};
// ── 자연어 앨범 만들기 (다단계) ─────────────────────────────────
// 1) 의도 분석: 요청을 '반드시 충족할 핵심 주제(subjects)' · '세부 조건(conditions, 모두 충족)' · 선호 · 제외 · 날짜·장소 · 불확실 조건으로 나눈다
// 2) 서버가 장소(addr)·시간(date)으로 정확히 거른다
// 3) 후보마다 AI 가 핵심 주제가 '중심'인지(main/minor/unclear)와 세부 조건별 yes/no/unclear, 제외 여부를 판정한다
//    (낱말이 겹친다고 자동으로 넣지 않는다 — '디자인'·'조명' 같은 넓은 낱말로 엉뚱한 사진이 들어오던 원인)
// 4) 서버가 판정을 규칙으로 정리: 확실히 맞음 → ids(기본 선택), 애매함 → review(추가 검토 후보), 불일치 → 제외
// 결과 개수는 채우지 않는다(맞는 사진이 1장이면 1장, 없으면 빈 목록).
const PLAN_VERSION = 2;
const albumParsePrompt = (request, cats) => {
  const today = new Date().toISOString().slice(0, 10);
  const y = Number(today.slice(0, 4));
  return '스마트 갤러리 앨범 요청을 검색 조건으로 구조화해 JSON만 출력하라. 오늘은 ' + today + '.\n' +
    '[규칙]\n' +
    '- subjects: 반드시 충족해야 하는 핵심 주제(무엇을 모으는지). 각 항목은 {"label":주제, "terms":[같은 뜻·하위 개념의 구체적인 이름 5~12개]}. ' +
    'terms 는 사진 정보에 그대로 나올 법한 1~2단어의 짧은 이름으로 쓰고, "디자인·사진·스타일·색상·분위기·조명·소품·의상·아이템"처럼 여러 주제에 두루 쓰이는 넓은 말은 넣지 않는다. ' +
    '요청에 구체적인 물건·대상(예: 운동화, 자전거)이 있으면 그 대상이 핵심 주제이고, 그 대상을 감싸는 넓은 분야 낱말(패션·생활 등)만으로 핵심 주제를 삼지 않는다. ' +
    '스크린샷·화면 캡처·문서·영수증·증명서 같은 이미지 유형이나 화면의 내용(예: 예약 화면, 상품 페이지)을 찾는 요청도 그것이 핵심 주제다. 요청에 대상 없이 장소·시간만 있으면 빈 배열.\n' +
    '- subject_logic: subjects 가 여럿일 때 "A나 B·A 또는 B" 이면 "or", "A와 B가 함께 있는" 이면 "and". 하나면 "or".\n' +
    '- conditions: 핵심 주제를 좁히는 세부 조건(색·소재·톤·스타일·형태·사람·행동 등). 모두 충족해야 한다(AND). 각 항목 {"label":조건, "terms":[사진 정보에 나올 법한 1~2단어의 같은 뜻 표현 3~8개 — 색·소재 조건이면 그 색·소재 이름 자체(예: 빨강, 레드 / 가죽, 레더)]}. 요청에 실제로 있는 조건만 쓰고 새로 만들지 않는다.\n' +
    '- prefer: "~면 좋겠어·되도록" 처럼 있으면 좋은 조건(판정에 쓰지 않음). uncertain: "예쁜·괜찮은·느낌 있는"처럼 기준이 모호한 표현(판정에 쓰지 않음).\n' +
    '- exclude: "~은 빼고·제외" 조건. 각 항목 {"label":대상, "terms":[이름 2~8개]}.\n' +
    '- place.terms: 요청의 장소를 사진 주소(시·구·동 행정 주소)에 나올 이름으로 펼친다. 생활권 지명은 행정동 이름들로 펼치고 원래 지명도 넣는다. 장소가 "무엇을 찍었는지"(예: 카페 인테리어의 카페)이면 place 가 아니라 subjects 다.\n' +
    '- time: "올여름·작년·10월·최근" 같은 시간 표현은 오늘 기준 날짜 범위(from·to, YYYY-MM-DD). 여름=6~8월, 봄=3~5월, 가을=9~11월, 겨울=12~2월.\n' +
    '- kind: 분위기·감성·느낌만 요청하면(따뜻한·쓸쓸한·청량한 등) "mood" — 이때 subjects 는 빈 배열, conditions 에 그 분위기 하나, mood_cues 에 그 분위기를 만드는 사진에 실제로 보이는 단서 8~15개(빛·색·날씨·시간대·장면). 그 밖에는 "object", mood_cues 는 빈 배열.\n' +
    '- category: 사진들의 색감·분위기가 아니라 사용자가 이 앨범을 만드는 목적으로 고른다. 내가 겪은 순간의 기록(여행·사람·먹은 것·행사)이면 기록·추억 쪽, 좋아하는 스타일·꾸밈·물건·영감 모음이면 취향 쪽, 업무·과제·프로젝트 자료면 작업 쪽, 증명서류면 그에 맞는 카테고리. ' +
    '목적이 둘 이상으로 읽히면(예: 레퍼런스가 취미인지 업무인지) 가장 그럴듯한 것을 고르고 category_sure=false.\n' +
    '[예시]\n' +
    '요청 "검은색 자동차 사진" → {"title":"검은색 자동차","place":{"has":false,"terms":[]},"time":{"from":null,"to":null},"kind":"object","subjects":[{"label":"자동차","terms":["자동차","승용차","차량","SUV","세단","스포츠카"]}],"subject_logic":"or","conditions":[{"label":"검은색","terms":["검은색","블랙","검정"]}],"prefer":[],"uncertain":[],"exclude":[],"mood_cues":[],"category":"<취향 쪽 id>","category_sure":false}\n' +
    '요청 "작년 여름 신촌에서 먹은 음식" → {"title":"작년 여름 신촌 맛집","place":{"has":true,"terms":["신촌","창천동","신촌동","대현동","대신동","노고산동"]},"time":{"from":"' + (y - 1) + '-06-01","to":"' + (y - 1) + '-08-31"},"kind":"object","subjects":[{"label":"음식","terms":["음식","요리","식사","디저트","음료","메뉴"]}],"subject_logic":"or","conditions":[],"prefer":[],"uncertain":[],"exclude":[],"mood_cues":[],"category":"<추억 쪽 id>","category_sure":true}\n' +
    '요청 "꽃이나 나무 사진" → {"title":"꽃과 나무","place":{"has":false,"terms":[]},"time":{"from":null,"to":null},"kind":"object","subjects":[{"label":"꽃","terms":["꽃","장미","벚꽃","튤립","꽃다발"]},{"label":"나무","terms":["나무","숲","가로수","소나무"]}],"subject_logic":"or","conditions":[],"prefer":[],"uncertain":[],"exclude":[],"mood_cues":[],"category":"<추억 쪽 id>","category_sure":false}\n' +
    '요청 "여행 사진 중 음식은 빼고" → {"title":"여행의 순간들","place":{"has":false,"terms":[]},"time":{"from":null,"to":null},"kind":"object","subjects":[{"label":"여행","terms":["여행","관광지","명소","풍경","휴양지"]}],"subject_logic":"or","conditions":[],"prefer":[],"uncertain":[],"exclude":[{"label":"음식","terms":["음식","요리","식사","디저트"]}],"mood_cues":[],"category":"<추억 쪽 id>","category_sure":true}\n' +
    '요청 "쓸쓸한 느낌의 사진" → {"title":"쓸쓸한 장면","place":{"has":false,"terms":[]},"time":{"from":null,"to":null},"kind":"mood","subjects":[],"subject_logic":"or","conditions":[{"label":"쓸쓸하고 고요한 분위기","terms":["쓸쓸한","고요한"]}],"prefer":[],"uncertain":[],"exclude":[],"mood_cues":["비","흐림","안개","빈 거리","빈 벤치","홀로","가로등","밤","낙엽","회색 하늘"],"category":"<추억 쪽 id>","category_sure":false}\n' +
    '("<… 쪽 id>" 는 아래 카테고리 목록에서 목적에 맞는 실제 id 로 바꿔 쓴다.)\n' +
    '카테고리(category 는 이 중 id 하나):' + JSON.stringify(cats) + '\n요청:' + JSON.stringify(request) + '\nJSON:';
};

// 판정에 보이는 사진 정보 (v3 분석의 핵심 주제·피사체·부수 객체·시각 특징·스타일 포함, 예전 분석은 있는 필드만)
const PICK_FIELDS = ['topics', 'subj', 'cat', 'topic', 'caption', 'obj', 'vis', 'style', 'background', 'weather', 'time', 'place', 'food', 'people', 'summary', 'kw', 'type', 'items', 'text', 'rk'];
// 이미지의 '핵심'을 나타내는 필드 — 제외 조건 낱말은 여기에 나올 때만 규칙으로 뺀다 (배경에 스친 것은 AI 판정에 맡김)
const CORE_FIELDS = ['topics', 'subj', 'cat', 'topic', 'caption', 'food'];
const pickView = d => Object.fromEntries([['id', d.id], ...PICK_FIELDS.filter(k => d[k] != null && d[k] !== '' && !(Array.isArray(d[k]) && !d[k].length)).map(k => [k, d[k]])]);
const textOf = (d, fields) => fields.flatMap(k => (Array.isArray(d[k]) ? d[k] : [d[k]])).filter(v => typeof v === 'string').join(' ').toLowerCase();
const pickText = d => textOf(d, PICK_FIELDS);
const grounded = (d, words) => {
  const text = pickText(d);
  return (Array.isArray(words) ? words : []).map(w => String(w).replace(/^[a-z_]+\s*:\s*/i, '').trim().toLowerCase())
    .filter(w => w.length >= 1 && text.includes(w));
};
const describe = list => list.map((x, i) => `${i + 1}) ${x.label}${x.terms.length ? ' (예: ' + x.terms.join(', ') + ')' : ''}`).join(' ');
const albumPickPrompt = (db, intent) => {
  const { subjects, logic, conditions, exclude, mood } = intent;
  return '아래 사진 정보 목록에서 각 사진이 앨범 조건에 맞는지 판정해 JSON만 출력하라.\n' +
    (subjects.length
      ? '- 핵심 주제(' + (subjects.length > 1 ? (logic === 'and' ? '모두 함께 있어야 함' : '하나만 있어도 됨') : '반드시 있어야 함') + '): ' + describe(subjects) + '\n'
      : '- 핵심 주제 조건 없음: 모든 사진의 subject 를 "main" 으로 본다.\n') +
    (conditions.length ? '- 세부 조건(모두 충족해야 함, 순서대로 conds 에 판정): ' + describe(conditions) + '\n' : '') +
    (mood ? '- 분위기 조건이다. 분위기를 만드는 단서 예: ' + mood.join(', ') + '. 사진 정보에 적힌 빛·색·날씨·시간·장면으로만 판단한다.\n' : '') +
    (exclude.length ? '- 제외 조건(해당하면 ex=true): ' + describe(exclude) + '\n' : '') +
    '[판정 기준]\n' +
    '- subject: 핵심 주제가 이 사진의 중심(topics·subj·cat·topic·caption)으로 나오면 "main", 배경·부수 객체(obj·background)로만 스치면 "minor", 정보가 부족해 판단하기 어려우면 "unclear". ' +
    '핵심 주제가 아예 없으면 그 사진은 넣지 않는다 — 색·소재·분위기·날짜가 비슷해도, 다른 주제의 사진(예: 조건이 실내 공간인데 손·옷·음식이 중심인 사진)은 넣지 않는다.\n' +
    (conditions.length ? '- conds: 세부 조건마다 사진 정보에 그 조건이 나오면 "yes", 반대되는 정보가 있으면 "no", 판단할 정보가 없으면 "unclear".\n' : '') +
    '- evidence: 핵심 주제가 맞는 근거 낱말을 사진 정보에서 **글자 그대로** 복사(최대 3개). 사진 정보에 없는 말은 쓰지 않는다.\n' +
    '- 응답을 짧게: 핵심 주제가 main·minor·unclear 인 사진만 items 에 넣는다.\n' +
    '사진 정보:' + JSON.stringify(db.map(pickView)) + '\n' +
    '{"items":[{"id":사진 id,"subject":"main|minor|unclear",' + (conditions.length ? '"conds":["yes|no|unclear"],' : '') + '"ex":false,"evidence":["낱말"]}]}';
};
const PICK_BATCH = 50;
// AI 판정 후보 최대 장수 (그보다 많으면 핵심 주제·조건 낱말이 많이 나오는 사진부터)
const ALBUM_AI_MAX = 600;
// 판정에 쓰인 사진 정보의 지문 — 다시 분석해 정보가 바뀌면 판정을 새로 받는다
const photoPrint = d => {
  const str = JSON.stringify(pickView(d));
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
  return h.toString(36);
};
const INFO_TYPES = new Set([...TEXT_DENSE, 'artwork']);

const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '');
/** 근거 낱말이 핵심 주제(이름·같은 뜻 낱말)와 실제로 관련 있는지 — '패션'·'디자인' 같은 넓은 근거로 확실 판정이 나지 않게 */
const relatesTo = (words, groups) => {
  const names = groups.flatMap(g => [g.label, ...g.terms]).map(norm).filter(n => n.length >= 1);
  // 근거가 주제 낱말을 담고 있어야 함 (근거 '패션' 은 주제 '청바지 패션' 의 일부일 뿐이라 인정하지 않음)
  return words.map(norm).some(w => w && names.some(n => w.includes(n)));
};
/** 세부 조건 하나: 조건 낱말이 사진 정보에 실제로 있으면 yes, AI 가 no 면 no, 그 밖(AI yes 인데 낱말 없음 포함)은 unclear */
const condState = (text, cond, ai) => {
  const names = withStems([cond.label, ...cond.terms].map(x => x.toLowerCase())).filter(x => x.length >= 1);
  if (names.some(n => text.includes(n))) return 'yes';
  return ai === 'no' ? 'no' : 'unclear';
};

/** 판정 하나를 규칙으로 정리: 2 = 조건에 맞음(기본 선택), 1 = 검토 후보, 0 = 제외 */
function classify(d, c, intent) {
  if (!c || c.ex === true) return 0;
  const text = pickText(d);
  const conds = intent.conditions.map((cond, i) => condState(text, cond, c.conds?.[i]));
  if (conds.includes('no')) return 0; // 세부 조건이 분명히 어긋남
  if (!intent.subjects.length) return conds.every(x => x === 'yes') ? 2 : 1; // 핵심 주제 없음(분위기·조건만)
  const subj = c.subject;
  if (!['main', 'minor', 'unclear'].includes(subj)) return 0;
  // 근거가 실제 사진 정보에 있고 핵심 주제와 관련 있어야 '확실' (AND 면 주제마다, OR 면 하나라도)
  const ev = grounded(d, c.evidence), core = textOf(d, CORE_FIELDS);
  const relOne = g => relatesTo(ev, [g]) || [g.label, ...g.terms].filter(x => x.length >= 2).some(n => norm(core).includes(norm(n)));
  const related = intent.logic === 'and' ? intent.subjects.every(relOne) : intent.subjects.some(relOne);
  // 새 분석(v3: 핵심 주제·피사체가 따로 있음)인데 주제와 관련된 낱말이 하나도 없으면 AI 가 지어낸 판정으로 보고 뺀다.
  // 예전 분석은 정보가 적어 같은 뜻 낱말이 없을 수 있으므로 검토 후보로 남긴다.
  const v3 = Array.isArray(d.topics) && d.topics.length > 0;
  if (subj === 'main') return related ? (conds.every(x => x === 'yes') ? 2 : 1) : (v3 ? 0 : 1);
  return related ? 1 : 0; // 배경에 스치거나 애매한 사진: 관련 근거가 있을 때만 검토 후보
}

// 여러 주제에 두루 쓰이는 넓은 낱말 — 핵심 주제·조건의 '같은 뜻 낱말'로는 쓰지 않는다(그 낱말 자체가 주제 이름이면 유지)
const GENERIC_TERMS = new Set(['디자인', '스타일', '사진', '이미지', '색상', '컬러', '색', '분위기', '느낌', '감성', '조명', '소품', '장식', '아이템', '의상', '코디', '일상', '모습', '패션 아이템']);
const listOf = (v, n = 12) => (Array.isArray(v) ? v : []).map(x => String(x ?? '').trim()).filter(Boolean).slice(0, n);
const groupsOf = v => (Array.isArray(v) ? v : []).slice(0, 6).map(x => {
  const label = String(x?.label ?? x ?? '').trim().slice(0, 40);
  return { label, terms: listOf(x?.terms).filter(w => w === label || !GENERIC_TERMS.has(w)) };
}).filter(x => x.label);
// "나무색"·"우드톤"·"검정 컬러" → "나무"·"우드"·"검정" 처럼 색·톤 꼬리를 뗀 줄기도 함께 비교
const withStems = names => [...new Set(names.flatMap(n => {
  const stem = n.replace(/\s*(색상|컬러|색|톤)$/, '').trim();
  return stem.length >= 1 && stem !== n ? [n, stem] : [n];
}))];
// 요청에 '나·또는·이나·혹은·거나' 가 없으면 여러 핵심 주제는 모두 충족(AND) — "카페 인테리어"를 "카페 또는 인테리어"로 넓히지 않게
const OR_WORDS = /(\S나\s|또는|혹은|이나\s|거나|\bor\b|,|·)/;

async function album(b) {
  const request = typeof b.request === 'string' ? b.request.trim().slice(0, 500) : '';
  if (!request || !Array.isArray(b.db) || b.db.length > MAX_DB) return [400, { error: 'bad_request' }];
  const db = b.db.map(slimPhoto);
  const cats = cleanCats(b.categories);
  // 1) 의도 분석. 앱이 같은 요청으로 전에 받은 조건(plan)을 보내면 그대로 써서 매번 같은 결과가 나오게 한다.
  // 버전이 다른(예전 방식의) plan·판정 기록은 쓰지 않는다 — 예전 결과가 새 앨범에 섞이지 않게.
  const today = new Date().toISOString().slice(0, 10);
  const p = b.plan;
  const okQ = p && typeof p === 'object' && p.v === PLAN_VERSION && p.request === request &&
    p.q && typeof p.q === 'object' && !Array.isArray(p.q) && JSON.stringify(p.q).length <= 6000;
  const reuse = okQ && (p.today === today || !(p.q.time?.from || p.q.time?.to));
  const q = reuse ? p.q : await ask([{ type: 'input_text', text: albumParsePrompt(request, cats) }], { temperature: 0 });
  // seen: 이 요청으로 이미 판정한 사진 { id: [사진 정보 지문, 0|1|2] } — 사진 정보가 그대로면 다시 묻지 않는다
  const prevSeen = reuse && p.seen && typeof p.seen === 'object' && !Array.isArray(p.seen) ? p.seen : {};
  const seen = {};
  const plan = { v: PLAN_VERSION, request, today, q, seen };
  const title = String(q.title || '').trim().slice(0, 30) || request.slice(0, 15);
  const category = cats.some(c => c.id === q.category) ? q.category : null;
  const categorySure = category ? q.category_sure !== false : false;
  const done = (ids, review, reason = '') => [200, { title, ids, review, category, category_sure: categorySure, plan, reason }];

  const mood = q.kind === 'mood' && listOf(q.mood_cues, 30).length ? listOf(q.mood_cues, 30) : null;
  const intent = {
    subjects: mood ? [] : groupsOf(q.subjects),
    // (아래에서 비어 있으면 요청 전체를 핵심 주제로 채운다)
    logic: q.subject_logic === 'and' || !OR_WORDS.test(request + ' ') ? 'and' : 'or',
    conditions: groupsOf(q.conditions),
    exclude: groupsOf(q.exclude),
    mood,
  };

  // 해석이 비어 있으면(주제·조건·장소·시간·제외 모두 없음) 요청 전체를 핵심 주제로 — 사진 전체가 들어가지 않게
  const hasPlaceTime = (q.place?.has && listOf(q.place.terms).length) || q.time?.from || q.time?.to;
  if (!mood && !intent.subjects.length && !intent.conditions.length && !intent.exclude.length && !hasPlaceTime) {
    intent.subjects = [{ label: request.slice(0, 40), terms: [] }];
  }

  // 2) 장소·시간은 서버가 정확히 거른다
  let cand = db;
  const terms = (q.place?.has && Array.isArray(q.place.terms) ? q.place.terms : [])
    .map(t => String(t).trim()).filter(t => t.length >= 2);
  if (terms.length) {
    // '성수동' ↔ '성수2가3동' 처럼 행정동 번호·'가'가 붙어도 맞도록 지명 줄기로도 비교
    const stems = [...new Set(terms.flatMap(t => {
      const stem = t.replace(/(\d*가)?\d*동$/, '');
      return stem.length >= 2 && stem !== t ? [t, stem] : [t];
    }))];
    const hit = d => stems.some(t => [d.addr, d.place, d.caption, d.summary].some(v => typeof v === 'string' && v.includes(t)));
    cand = cand.filter(hit);
    if (!cand.length) {
      const located = db.filter(d => d.addr).length;
      return done([], [], located ? `'${terms[0]}'에서 찍은 사진을 찾지 못했어요.` : '위치 정보가 있는 사진이 없어 장소로 찾을 수 없어요.');
    }
  }
  const from = /^\d{4}-\d{2}-\d{2}$/.test(q.time?.from || '') ? q.time.from : null;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(q.time?.to || '') ? q.time.to : null;
  if (from || to) {
    cand = cand.filter(d => typeof d.date === 'string' && (!from || d.date >= from) && (!to || d.date <= to));
    if (!cand.length) return done([], [], '그 기간에 찍은 사진이 없어요.');
  }
  // 분위기 앨범은 '사진'만 — 스크린샷·문서 같은 정보 이미지는 분위기 대상이 아니다
  if (mood) cand = cand.filter(d => !INFO_TYPES.has(String(d.type || '')));
  // 제외 조건의 이름이 사진의 '핵심' 필드에 그대로 나오면 규칙으로 뺀다 (배경에만 스친 것은 AI 가 판정)
  const exTerms = intent.exclude.flatMap(x => [x.label, ...x.terms]).map(t => t.toLowerCase()).filter(t => t.length >= 2);
  if (exTerms.length) cand = cand.filter(d => !exTerms.some(t => textOf(d, CORE_FIELDS).includes(t)));
  cand = [...cand].sort((x, y) => Number(x.id) - Number(y.id)); // 매번 같은 순서로 판정
  if (!cand.length) return done([], [], '조건에 맞는 사진을 찾지 못했어요.');

  // 조건이 장소·시간뿐이면 AI 판정 없이 그대로
  if (!intent.subjects.length && !intent.conditions.length && !intent.exclude.length) {
    return done(cand.map(d => Number(d.id)), []);
  }

  // 3) AI 판정 (이미 판정한 사진은 기록을 쓰고, 많으면 핵심 주제·조건 낱말이 많이 나오는 사진부터 ALBUM_AI_MAX 장)
  const memo = d => { const m = prevSeen[d.id]; return Array.isArray(m) && m[0] === photoPrint(d) && [0, 1, 2].includes(m[1]) ? m[1] : null; };
  let toCheck = cand.filter(d => memo(d) === null);
  if (toCheck.length > ALBUM_AI_MAX) {
    const words = lexWords([...intent.subjects, ...intent.conditions].flatMap(x => [x.label, ...x.terms]).concat(mood || []));
    const score = d => { const t = pickText(d); return words.filter(w => t.includes(w)).length; };
    toCheck = toCheck.map(d => [d, score(d)]).sort((a, b) => b[1] - a[1] || Number(a[0].id) - Number(b[0].id))
      .slice(0, ALBUM_AI_MAX).map(x => x[0]).sort((x, y) => Number(x.id) - Number(y.id));
  }
  const batches = [];
  for (let i = 0; i < toCheck.length; i += PICK_BATCH) batches.push(toCheck.slice(i, i + PICK_BATCH));
  const results = await Promise.all(batches.map(part =>
    ask([{ type: 'input_text', text: albumPickPrompt(part, intent) }], { temperature: 0 })));
  const checks = new Map();
  for (const r of results) {
    for (const m of Array.isArray(r.items) ? r.items : []) {
      const id = Number(m?.id);
      if (toCheck.some(d => Number(d.id) === id)) checks.set(id, m);
    }
  }
  // 4) 정리: 조건에 맞음(ids) / 검토 후보(review) / 제외
  const ids = [], review = [];
  for (const d of cand) {
    const id = Number(d.id);
    let status = memo(d);
    if (status === null) {
      if (!toCheck.includes(d)) {
        // 판정 한도 밖: 제외 조건만 있는 요청이면 규칙으로 거른 사진을 그대로 두고, 주제가 있는 요청이면 넣지 않는다
        if (!intent.subjects.length && !intent.conditions.length) ids.push(id);
        continue;
      }
      status = classify(d, checks.get(id), intent); // 답에 없는 사진 = 핵심 주제 없음 → 제외
      seen[id] = [photoPrint(d), status];
    } else {
      seen[id] = [photoPrint(d), status];
    }
    if (status === 2) ids.push(id);
    else if (status === 1) review.push(id);
  }
  return done(ids, review, ids.length || review.length ? '' : '조건에 맞는 사진을 찾지 못했어요.');
}

// '흩어진 순간 모으기' 제안: 사진 분석 DB를 보고 만들 만한 앨범 요청 문장 2~3개
const suggestPrompt = db =>
  '너는 스마트 갤러리의 앨범 큐레이터다. 아래 사진 DB를 보고, 사용자가 앨범으로 모으면 좋을 만한 주제를 골라 ' +
  '앨범 요청 문장 3개를 만들어라. 규칙: 실제로 DB에 사진이 여러 장 있는 주제만, 서로 겹치지 않게, ' +
  '각 문장은 22자 이내의 자연스러운 한국어(예: "올여름 친구들과 함께했던 순간들", "비 오는 날 카페 사진만 모아줘"), ' +
  '사람 이름·신원은 쓰지 마라.\nDB:' + JSON.stringify(db) +
  '\nJSON만 출력: {"suggestions":["문장1","문장2","문장3"]}';

async function suggest(b) {
  if (!Array.isArray(b.db) || b.db.length > MAX_DB) return [400, { error: 'bad_request' }];
  if (b.db.length === 0) return [200, { suggestions: [] }];
  // 사진이 많으면 최근 300장으로 제안
  const db = [...b.db].sort((x, y) => String(y.date || '').localeCompare(String(x.date || ''))).slice(0, AI_DB).map(slimPhoto);
  const r = await ask([{ type: 'input_text', text: suggestPrompt(db) }]);
  const suggestions = [...new Set((Array.isArray(r.suggestions) ? r.suggestions : [])
    .map(x => String(x || '').trim().slice(0, 30)).filter(Boolean))].slice(0, 3);
  return [200, { suggestions }];
}

export { DEFAULT_CATS, cleanCats, albumParsePrompt, PICK_FIELDS, CORE_FIELDS, pickView, pickText, grounded, albumPickPrompt, PICK_BATCH, ALBUM_AI_MAX, PLAN_VERSION, photoPrint, INFO_TYPES, classify, album, suggestPrompt, suggest };
