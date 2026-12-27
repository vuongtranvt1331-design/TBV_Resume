import { lessonTimeline } from './timeline.js';
import { progressOverview } from './progress.js';
import { demoReport } from './demo.js';

const skills = { listening: 'Nghe', speaking: 'Nói', reading: 'Đọc', writing: 'Viết' };
const support = { independent: 'Tự làm', hint: 'Có gợi ý', guided: 'Có hướng dẫn', unknown: 'Chưa rõ mức hỗ trợ' };
const attendance = {
  on_time: 'Đúng giờ', cancelled: 'Nghỉ buổi', late: 'Muộn giờ', absent: 'Vắng', excused: 'Nghỉ có phép',
  makeup: 'Học bù', unknown: 'Chưa có điểm danh'
};
const focus = ['', 'Thường xuyên cần hỗ trợ', 'Đôi lúc cần nhắc', 'Ổn định', 'Chủ động'];
const milestones = {
  independent: 'Đạt độc lập', supported: 'Đạt khi có hỗ trợ',
  learning: 'Đang luyện tập', planned: 'Sắp học'
};
const get = id => document.getElementById(id);
const view = get('view');
const dialog = get('assessmentDetail');
const tabs = [...document.querySelectorAll('#family [data-view]')];
const ns = 'http://www.w3.org/2000/svg';
const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const fmt = value => number.format(value);
const join = (...items) => items.filter(Boolean).join(' · ');
const numeric = Number.isFinite;
const shortDate = date => date?.split('-').reverse().slice(0, 2).join('/');
const fullDate = date => date?.split('-').reverse().join('/');
const lessonName = s => s.attendance === 'cancelled' ? 'Nghỉ học'
  : numeric(s.number) ? 'Buổi ' + s.number : 'Ca học';
const stamp = s => join(lessonName(s), fullDate(s.date), s.slot);
let report, sessions, selected, skill, seriesKey, page, month;
const attended = s => ['present', 'on_time', 'late', 'makeup'].includes(s.attendance);
function arrivals(rows) {
  const totals = {on_time:0,late:0};
  for (const row of rows) {
    if (Object.hasOwn(totals, row.attendance) && wasTaught(row)) totals[row.attendance]++;
  }
  if (!totals.on_time && !totals.late) return [];
  return Object.entries(totals).map(([key,n]) => ({key,label:attendance[key],n}));
}
function wasTaught(s) {
  if (s.attendance === 'cancelled') return false;
  return typeof s.taught === 'boolean' ? s.taught : attended(s);
}
function totals() {
  const taught = sessions.filter(wasTaught);
  const prior = report.student.priorSessions || 0;
  const count = taught.filter(attended).length + prior;
  const lastNumber = taught.filter(s => numeric(s.number)).at(-1)?.number;
  const total = report.student.totalSessions;
  return { taught, prior, count, lastNumber, total };
}
function updateCover() {
  const { count, prior, total, lastNumber } = totals();
  const header = get('courseStats');
  const showBar = total && total >= count;
  const amount = showBar ? count + ' / ' + total : count;
  const pct = showBar ? Math.round(100 * count / total) + '%' : '';
  header.replaceChildren(div('course-count', el('strong', '', amount + ' buổi đã học'), span('', pct)));
  if (showBar) {
    const bar = el('progress');
    bar.value=count; bar.max=total;
    bar.setAttribute('aria-label', 'Số buổi tham gia đã xác nhận');
    header.append(bar);
  }
  const qualifier = join(prior && ('Gồm ' + prior + ' buổi trước bàn giao'),
    lastNumber && lastNumber !== count && ('Lớp đã tới buổi ' + lastNumber),
    !lastNumber && count > 0 && 'Theo các ca đã điểm danh');
  if (qualifier) header.append(p(qualifier, 'course-caption'));
}

// Only static markup lives in index.html. Every value from the report is plain text.
function el(tag, cls, ...parts) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const part of parts) {
    if (part == null || part === false || part === '') continue;
    if (part instanceof Node) node.append(part);
    else {
      const text = document.createTextNode('');
      text.textContent = String(part);
      node.append(text);
    }
  }
  return node;
}
const div = (cls, ...parts) => el('div', cls, ...parts);
const span = (cls, ...parts) => el('span', cls, ...parts);
const p = (text, cls = '') => el('p', cls, text);
function svg(tag, attrs) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}
function icon(key) {
  const node = svg('svg', { class: 'icon', 'aria-hidden': 'true' });
  node.append(svg('use', { href: '#i-' + (key === 'reading' ? 'book' : key) }));
  return node;
}
function button(cls, action, ...parts) {
  const b = el('button', cls, ...parts);
  b.type = 'button';
  b.addEventListener('click', action);
  return b;
}
function iconButton(name, label, action) {
  const b = button('square ' + name, action, icon(name === 'prev' ? 'next' : name));
  b.title = label;
  b.setAttribute('aria-label', label);
  return b;
}
function card(symbol, title, ...body) {
  return el('section', 'panel panel-' + symbol, el('h2', 'section-title', icon(symbol), title), ...body);
}
function field(title, value) {
  return value && div('field', el('h3', '', title), p(value, 'copy'));
}
function empty(text) {
  return div('empty', icon('book'), p(text));
}
function clearDetail() {
  if (dialog.open) dialog.close();
  dialog.replaceChildren();
}
function byStart(a, b) {
  const date = a.date.localeCompare(b.date);
  if (date) return date;
  const time = slot => slot?.match(/\d{1,2}:\d{2}/)?.[0].padStart(5, '0');
  const first = time(a.slot), second = time(b.slot);
  if (first && second && first !== second) return first.localeCompare(second);
  return (a.number ?? 0) - (b.number ?? 0);
}
// The portfolio uses only local, fictional reports. No account or file access.
function showReport() {
  clearDetail();
  report = demoReport(report?.student.id);
  sessions = [...report.sessions].sort(byStart);
  selected = sessions.at(-1);
  month = '';
  updateCover();
  page = 'lesson';
  skill = Object.keys(skills).find(k => sessions.some(s => s.assessments.some(a => a.skill === k))) || 'listening';
  seriesKey = '';
  get('studentName').textContent = report.student.name;
  get('course').textContent = join(report.student.course, report.student.level);
  render();
  window.scrollTo(0, 0);
}
function render() {
  for (const tab of tabs) {
    if (tab.dataset.view === page) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  view.replaceChildren(page === 'lesson' ? lesson() : page === 'progress' ? progress() : roadmap());
  get('announcement').textContent = page === 'lesson' ? (selected ? stamp(selected) : 'Danh sách buổi học')
    : page === 'progress' ? 'Tiến bộ · ' + skills[skill] : page === 'roadmap' ? 'Lộ trình' : 'Chưa có buổi học';
}
function goToSession(s) {
  clearDetail();
  selected = s;
  month = '';
  page = 'lesson';
  render();
  const article = view.querySelector('.lesson-entry.is-open');
  (article || view).scrollIntoView({ block: 'start' });
  article?.querySelector('.lesson-toggle')?.focus({ preventScroll: true });
}

function lesson() {
  const prior = (report.student.priorRecords || []).map(row => ({
    ...row, date: '', slot: 'Trước bàn giao', beforeHandover: true, taught: true
  }));
  return lessonTimeline({
    sessions: [...prior.sort(byStart), ...sessions], selected, month,
    chooseMonth: value => { month = value; selected = null; render(); },
    onSelect: s => { selected = s; }, editSample,
    renderBody, attended, wasTaught, attendance, arrivals, lessonName, stamp, el, div, span, p,
    icon, button, card, fmt, fullDate, shortDate, empty
  });
}

// Try a teacher update without persisting it or contacting a family.
function editSample(s) {
  const title = el('h2', '', 'Cập nhật buổi học');
  title.id = 'detailTitle';
  const form = el('form', 'sample-form');
  form.method = 'dialog';
  form.autocomplete = 'off';
  const inputs = {};
  for (const [key, label, rows] of [
    ['comment', 'Nhận xét của giáo viên', 3],
    ['homework', 'Bài tập mới', 3],
    ['due', 'Hạn nộp', 1],
    ['next', 'Buổi tới', 2]
  ]) {
    const input = el(rows === 1 ? 'input' : 'textarea');
    if (rows > 1) input.rows = rows;
    input.value = s[key];
    input.maxLength = rows === 1 ? 100 : 600;
    input.required = key === 'comment' || key === 'homework';
    input.addEventListener('input', () => input.setCustomValidity(''));
    inputs[key] = input;
    form.append(el('label', '', label, input));
  }
  form.append(el('button', 'action', 'Xem báo cáo đã sửa'));
  form.addEventListener('submit', event => {
    event.preventDefault();
    for (const input of Object.values(inputs)) {
      if (input.required && !input.value.trim()) {
        input.setCustomValidity('Vui lòng nhập nội dung.');
        input.reportValidity();
        return;
      }
    }
    for (const [key, input] of Object.entries(inputs)) s[key] = input.value.trim();
    clearDetail();
    render();
    view.querySelector('.sample-edit')?.focus({ preventScroll: true });
    get('announcement').textContent = 'Đã cập nhật báo cáo mẫu của ' + report.student.name;
  });
  dialog.replaceChildren(
    div('dialog-bar', span('eyebrow', report.student.name, ' · ', lessonName(s)), iconButton('close', 'Hủy chỉnh sửa', clearDetail)),
    title, p('Bản thử chỉ hiển thị trên trang này. Khi đổi học viên hoặc tải lại trang, thay đổi sẽ mất.', 'hint'), form
  );
  dialog.showModal();
  dialog.scrollTop = 0;
}

function renderBody(s) {
  const focusText = join(focus[s.focus], s.focusNote) || 'Chưa ghi nhận';
  const notes = (s.comment || s.focus || s.focusNote || s.next) && card('note', 'Nhận xét của giáo viên',
    s.comment && p(s.comment, 'lead copy'), field('Tập trung', focusText), field('Buổi tới', s.next));
  const results = !!s.assessments.length && card('trend', 'Kết quả trong buổi',
    ...s.assessments.map(a => scoreRow(s, a)), p('Chọn từng kết quả để xem chi tiết.', 'hint'));
  const tasks = (s.previousHomework || s.homework || s.due) && card('tasks', 'Bài tập',
    field('Bài buổi trước', s.previousHomework), field('Bài mới', s.homework),
    s.due && div('deadline', icon('time'), span('copy', 'Hạn nộp · ' + s.due)));
  const blocks = s.blocks.filter(b => b.title || b.detail);
  const content = (blocks.length || s.vocabulary) && card('book', 'Nội dung đã học',
    ...blocks.map((b, i) => div('block', span('index', i + 1),
      div('', b.title && el('h3', '', b.title), b.detail && p(b.detail, 'copy')))),
    field('Từ vựng', s.vocabulary));
  const main = [notes, content].filter(Boolean), side = [results, tasks].filter(Boolean);
  const body = div('lesson-grid', main.length && side.length
    ? div('column left', ...main) : div('column full', ...main, ...side),
    !!(side.length && main.length) && div('column right', ...side));
  return main.length || side.length ? body : empty('Chưa có ghi chú chi tiết cho buổi này.');
}

function score(a) {
  if (a.status === 'missing') return a.score === 0 ? '0' : 'Chưa có điểm';
  if (a.status === 'pending') return 'Chờ chấm';
  if (!numeric(a.score)) return a.status === 'practice' ? 'Luyện tập' : 'Chưa có điểm';
  return fmt(a.score) + (a.max > 0 ? '/' + fmt(a.max) : '');
}
function assessmentType(a) {
  if (a.status === 'missing') return a.score === 0 ? 'Quá hạn, chưa làm' : 'Thiếu bài';
  if (a.status === 'pending') return 'Chờ chấm';
  return join(a.status === 'practice' && 'Luyện tập', support[a.support] || support.unknown);
}
function scoreRow(s, a, history = false) {
  const head = history ? (a.label || skills[a.skill]) : skills[a.skill];
  const context = history ? stamp(s) : a.label;
  return button('score-row ' + a.status, () => showDetail(s, a),
    !history && span('skill-icon ' + a.skill, icon(a.skill)),
    span('row-copy', el('strong', '', head), context && span('sub', context),
      a.status !== 'pending' && span('sub condition', assessmentType(a))),
    span('score', score(a)), icon('next'));
}
function showDetail(s, a) {
  const title = el('h2', '', a.label || skills[a.skill]);
  title.id = 'detailTitle';
  const info = [
    field('Nhận xét', a.observation), field('Minh chứng', a.evidence),
    field('Cách sửa', a.correction), field('Kết quả sau đó', a.followUp)
  ].filter(Boolean);
  dialog.replaceChildren(
    div('dialog-bar', span('eyebrow', icon(a.skill), skills[a.skill]), iconButton('close', 'Đóng chi tiết', clearDetail)),
    title, p(stamp(s), 'sub'),
    div('result', el('strong', 'big', score(a)), span('', join(a.level, a.status !== 'pending' && assessmentType(a)))),
    a.status === 'missing' && a.score === 0 ? p('Điểm 0 do quá hạn chưa làm chỉ tính vào bài tập, không tính vào xu hướng năng lực.', 'hint') : '',
    ...info,
    !info.length && a.status === 'graded' ? p('Chưa có nhận xét hoặc minh chứng được công bố.', 'hint') : '',
    page === 'progress' ? button('action', () => goToSession(s), 'Xem buổi học', icon('next')) : ''
  );
  dialog.showModal();
  dialog.scrollTop = 0;
}

// One vote per session, even if that session contains several tasks of the same type.
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
function seriesFor(entries) {
  const groups = new Map();
  for (const { s, a } of entries) {
    if (!wasTaught(s) || ['absent', 'excused'].includes(s.attendance)) continue;
    if (a.status !== 'graded' || a.support !== 'independent' || !a.group?.trim() ||
        !a.level?.trim() || !numeric(a.score) || !numeric(a.max) ||
        a.max <= 0 || a.score < 0 || a.score > a.max) continue;
    const key = JSON.stringify([a.skill, a.group, a.level, a.max]);
    if (!groups.has(key)) groups.set(key, { key, a, bySession: new Map() });
    const group = groups.get(key);
    if (!group.bySession.has(s.id)) group.bySession.set(s.id, { s, items: [] });
    group.bySession.get(s.id).items.push(a);
  }
  return [...groups.values()].map(({ key, a, bySession }) => {
    const points = [...bySession.values()].slice(0, 6).reverse();
    for (const point of points) point.value = mean(point.items.map(item => item.score));
    return { key, a, points };
  }).sort((x, y) => y.points.length - x.points.length);
}

function showPoint({ s, items }) {
  if (items.length === 1) return showDetail(s, items[0]);
  const title = el('h2', '', stamp(s));
  title.id = 'detailTitle';
  dialog.replaceChildren(div('dialog-bar', span('eyebrow', 'Các bài cùng dạng'), iconButton('close', 'Đóng', clearDetail)),
    title, ...items.map(a => scoreRow(s, a)));
  dialog.showModal();
  dialog.scrollTop = 0;
}

function chart({ a, points }) {
  const plot = div('plot');
  const line = svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const coordinates = [];
  const ticks = div('ticks', ...[a.max, a.max / 2, 0].map(v => span('', fmt(v))));
  plot.append(line);
  points.forEach((point, i) => {
    const x = 100 * i / (points.length - 1), y = 100 * (1 - point.value / a.max);
    coordinates.push(x + ',' + y);
    const dot = button('dot', () => showPoint(point), span('value', fmt(point.value)));
    const date = shortDate(point.s.date);
    const label = join(stamp(point.s), fmt(point.value) + '/' + fmt(a.max), 'Xem chi tiết');
    dot.title = label;
    dot.setAttribute('aria-label', label);
    dot.style.left = x + '%';
    dot.style.top = y + '%';
    const axis = span('date', date);
    axis.style.left = x + '%';
    plot.append(dot, axis);
  });
  const path = 'M' + coordinates.join(' L');
  line.append(svg('path', { d: path + ' L100,100 H0 Z', class: 'fill' }),
    svg('path', { d: path, class: 'line', 'vector-effect': 'non-scaling-stroke' }));
  return div('chart', ticks, plot);
}

function trend(groups) {
  const area = card('trend', 'Xu hướng điểm');
  if (!groups.length) {
    area.append(p('Chưa có điểm đủ thông tin để so sánh. Chỉ so các bài đã chấm, tự làm, cùng dạng, mức độ và thang điểm.', 'muted'));
    return area;
  }
  const group = groups.find(g => g.key === seriesKey) || groups[0];
  const { points, a } = group;
  const groupName = item => join(item.label || skills[item.skill], item.level, 'Thang ' + fmt(item.max));
  if (groups.length > 1) {
    const select = el('select', 'series');
    select.setAttribute('aria-label', 'Chọn nhóm bài để so sánh');
    groups.forEach(({ a: item, key, points: list }, index) => {
      const option = el('option', '', (index + 1) + '. ' + join(groupName(item), 'Gần nhất ' + fullDate(list.at(-1).s.date)));
      option.value = key;
      option.selected = key === group.key;
      select.append(option);
    });
    select.addEventListener('change', () => {
      seriesKey = select.value;
      render();
      view.querySelector('.series').focus({ preventScroll: true });
    });
    area.append(select);
  } else area.append(el('h3', 'group-name', groupName(a)));
  const enough = points.length === 6;
  if (enough) {
    const values = points.map(point => point.value);
    const before = mean(values.slice(0, 3)), recent = mean(values.slice(3));
    const delta = Math.round((recent - before) * 100) / 100;
    const text = delta === 0 ? 'Không đổi' : (delta > 0 ? 'Tăng ' : 'Giảm ') + fmt(Math.abs(delta)) + ' điểm';
    area.append(div('means',
      div('', span('sub', '3 ca trước'), el('strong', '', fmt(before) + '/' + fmt(a.max))),
      div('', span('sub', '3 ca gần nhất'), el('strong', '', fmt(recent) + '/' + fmt(a.max))),
      span('badge ' + (delta < 0 ? 'late' : ''), text)));
  } else {
    area.append(p('Có ' + points.length + '/6 ca tự làm cùng điều kiện. Chưa đủ dữ liệu để kết luận xu hướng.', 'notice'));
  }
  if (points.length > 1) area.append(chart(group), p('Chọn một điểm để xem bài làm và nhận xét.', 'hint'));
  const note = 'Chỉ so điểm đã chấm của các bài tự làm cùng dạng, mức độ và thang điểm.' +
    (points.some(point => point.items.length > 1) ? ' Mỗi ca có nhiều bài cùng nhóm được tính bằng điểm trung bình của các bài đó.' : '');
  area.append(p(note, 'hint rule'));
  return area;
}

function openSkill(key, groupKey = '') {
  skill = key;
  seriesKey = groupKey;
  render();
  view.querySelector('.skills')?.scrollIntoView({ block: 'start' });
  view.querySelector('.skill[aria-pressed="true"]')?.focus({ preventScroll: true });
}

function progress() {
  const summary = progressOverview({
    student: report.student, sessions, skills, seriesFor, openSkill, goToSession, attendance, arrivals,
    attended, wasTaught, el, div, span, p, icon, button, card, fmt, shortDate, stamp, lessonName
  });
  return div('progress-content', summary, skillDetails());
}

function skillDetails() {
  const entries = sessions.slice().reverse().flatMap(s => s.assessments.map(a => ({ s, a })));
  const filters = div('skills');
  for (const [key, name] of Object.entries(skills)) {
    const b = button('skill ' + key, () => openSkill(key), icon(key), name);
    b.setAttribute('aria-pressed', String(key === skill));
    filters.append(b);
  }
  const items = entries.filter(e => e.a.skill === skill);
  if (!items.length) return div('progress', filters, empty(entries.length
    ? 'Chưa có kết quả kỹ năng ' + skills[skill] + ' được công bố.'
    : 'Chưa có điểm theo kỹ năng trong báo cáo này.'));
  const history = card('time', 'Lịch sử · ' + skills[skill],
    ...items.map(({ s, a }) => scoreRow(s, a, true)));
  const withScores = items.some(({ a }) => numeric(a.score) && ['graded', 'practice'].includes(a.status));
  return div('progress', filters, withScores
    ? div('progress-grid', trend(seriesFor(items)), history)
    : div('column full', p('Chưa có điểm đánh giá năng lực cho kỹ năng ' + skills[skill] + '.', 'muted'), history));
}

function milestone(item) {
  const refs = item.sessionIds.map(id => sessions.find(s => s.id === id)).filter(Boolean);
  const links = div('references');
  for (const s of refs) {
    const b = button('jump', () => goToSession(s), join(lessonName(s), shortDate(s.date), s.slot), icon('next'));
    b.title = stamp(s);
    links.append(b);
  }
  return el('li', 'milestone ' + item.status,
    span('marker', icon(item.status === 'independent' ? 'star' : item.status === 'planned' ? 'flag' : 'book')),
    div('mile-content',
      div('mile-meta', span('badge', milestones[item.status]), item.date && span('sub', fullDate(item.date))),
      el('h3', '', item.title), item.detail && p(item.detail, 'copy'), refs.length > 0 && links));
}
function studyPath(taught) {
  const studied = taught.filter(s => attended(s) && (s.unit || s.topic));
  if (!studied.length) return null;
  const chapters = [];
  for (const s of studied) {
    const label = s.unit || s.topic;
    if (chapters.at(-1)?.label !== label) chapters.push({label, rows: []});
    chapters.at(-1).rows.push(s);
  }
  const list = el('ol', 'timeline path-list');
  chapters.forEach(({label,rows},i) => {
    const latest = i === chapters.length - 1;
    const topics = [...new Set(rows.map(s=>s.topic).filter(t=>t && t!==label))];
    const links = div('references');
    for (const s of rows) links.append(button('jump', () => goToSession(s),
      join(lessonName(s), shortDate(s.date), !s.number && s.slot), icon('next')));
    list.append(el('li','milestone ' + (latest ? 'learning' : 'studied'),
      span('marker', icon('book')), div('mile-content',
        span('badge', latest ? 'Gần nhất' : 'Đã học'), el('h3', '', label),
        topics.length > 0 && p(topics.join(' · '), 'copy'), links)));
  });
  return card('book', 'Nội dung theo chặng', list);
}

function roadmap() {
  const { goal, course, level } = report.student;
  const { count, total, taught, prior, lastNumber } = totals();
  const overview = card('map', 'Tiến độ khóa học', field('Khóa học', join(course, level)), field('Mục tiêu', goal));
  const panel = div('column', overview);
  overview.append(div('tally', el('strong', 'big', String(count)),
    span('', total ? '/ ' + total + ' buổi đã học' : 'buổi đã học')));
  if (total && total >= count) {
    const bar = el('progress');
    bar.max = total; bar.value = count;
    bar.setAttribute('aria-label', 'Số buổi tham gia đã xác nhận');
    overview.append(bar);
  }
  const tally = div('attendance-tally');
  const line = (label, value) => tally.append(div('', span('',label),el('strong','',value)));
  line('Buổi lớp gần nhất', lastNumber ? 'Buổi ' + lastNumber : 'Chưa ghi số');
  line('Ca đã dạy có ngày', taught.length);
  line('Đã học trong các ca này', taught.filter(attended).length);
  if (prior) line('Đã học trước bàn giao', prior);
  for (const {label,n} of arrivals(taught.concat(report.student.priorRecords || []))) line(label,n);
  for (const key of ['makeup','excused','absent','cancelled','unknown']) {
    const n = sessions.filter(s => s.attendance === key).length;
    if (n) line(attendance[key], n);
  }
  overview.append(tally,p('Chỉ cộng những buổi có xác nhận tham gia. Số thứ tự của lớp có thể khác số buổi con đã học.', 'hint'));
  const completed = report.milestones.filter(m => m.status === 'independent');
  const remaining = report.milestones.filter(m => m.status !== 'independent');
  if (completed.length) panel.append(card('star', 'Thành tựu', el('ul', 'timeline', ...completed.map(milestone))));
  const goals = div('column', studyPath(taught));
  if (remaining.length) goals.append(card('flag', 'Mục tiêu từng chặng', el('ul', 'timeline', ...remaining.map(milestone))));
  if (!goals.childElementCount) goals.append(empty('Chưa có nội dung cho từng chặng học.'));
  return div('roadmap', panel, goals);
}

for (const tab of tabs) tab.addEventListener('click', () => {
  const pinned = document.querySelector('.switcher').getBoundingClientRect().top <= 1;
  page = tab.dataset.view;
  render();
  if (pinned) view.scrollIntoView({block:'start'});
});
get('printReport').addEventListener('click', () => window.print());
dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) clearDetail();
});
dialog.addEventListener('close', () => { if (!dialog.open) dialog.replaceChildren(); });
get('switchStudent').addEventListener('click', showReport);
showReport();
