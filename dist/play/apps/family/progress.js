const homework = {
  complete: 'Hoàn thành', partial: 'Làm một phần', incomplete: 'Chưa hoàn thành',
  missing: 'Thiếu bài', not_submitted: 'Chưa nộp'
};
const focusLabels = ['', 'Thường xuyên cần hỗ trợ', 'Đôi lúc cần nhắc', 'Ổn định', 'Chủ động'];
const unrecorded = 'Chưa ghi nhận';
const day = 86400000;
const dateNumber = s => Date.parse(s.date + 'T00:00:00Z');
const monday = time => time - ((new Date(time).getUTCDay() + 6) % 7) * day;
const hasWords = s => Number.isInteger(s.wordsLearned) && s.wordsLearned >= 0 &&
  Number.isInteger(s.wordsAssigned) && s.wordsAssigned > 0 && s.wordsLearned <= s.wordsAssigned;
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const tone = (n, total) => !total ? '' : n >= .8 * total ? 'high' : n >= .5 * total ? 'mid' : 'low';

// The report is a snapshot. Use its dates, never the viewer's date or a guessed start date.
function weeklyRecords(lessons) {
  const weeks = new Map();
  for (const s of lessons) {
    const start = monday(dateNumber(s));
    if (!Number.isFinite(start)) continue;
    if (!weeks.has(start)) weeks.set(start, []);
    weeks.get(start).push(s);
  }
  return weeks;
}

export function progressOverview({
  student, sessions, skills, seriesFor, openSkill, goToSession, attended, wasTaught, attendance, arrivals,
  el, div, span, p, icon, button, card, fmt, shortDate, stamp, lessonName
}) {
  const lessons = sessions.filter(s => wasTaught(s) && !['absent', 'excused', 'cancelled'].includes(s.attendance));
  // Undated records from before the handover count only in confirmed totals.
  const prior = (student.priorRecords || []).filter(attended).sort((a, b) => a.number - b.number);
  const checked = prior.concat(sessions.filter(s => attended(s) || ['absent', 'excused'].includes(s.attendance)));
  const present = checked.filter(attended).length;
  const assigned = prior.concat(lessons).filter(s => Object.hasOwn(homework, s.homeworkStatus));
  const complete = assigned.filter(s => s.homeworkStatus === 'complete').length;
  const words = lessons.filter(hasWords);
  const learned = sum(words, 'wordsLearned'), target = sum(words, 'wordsAssigned');
  const fraction = (n, total) => fmt(n) + '/' + fmt(total);
  const percent = (n, total) => total ? fmt(100 * n / total) + '%' : unrecorded;
  const weekLabel = start => [start, start + 6 * day]
    .map(time => shortDate(new Date(time).toISOString().slice(0, 10))).join(' – ');

  function sessionLink(s, text, color = '') {
    if (!s.id) return div('fo-link fo-prior',
      span('fo-copy', lessonName(s), span('sub', 'Trước bàn giao')), span('fo-result', text));
    const link = button('fo-link', () => goToSession(s),
      span('fo-copy', span('', s.topic || s.unit || lessonName(s)), span('sub', stamp(s))),
      span('fo-result ' + color, text), icon('next'));
    link.title = 'Xem ' + stamp(s);
    return link;
  }

  function weeklyPace(weeks) {
    const start = dateNumber(lessons[0]), last = dateNumber(lessons.at(-1));
    const end = monday(last + day); // Exclusive end of the last complete Monday–Sunday week.
    const previous = end - 14 * day, recent = end - 7 * day;
    const before = weeks.get(previous), after = weeks.get(recent);
    const goal = student.dailyWordGoal;
    const pace = div('fo-pace', el('h3', '', 'Nhịp học theo tuần'));
    if (Number.isInteger(goal) && goal > 0) {
      pace.append(p('Mục tiêu ' + fmt(goal) + ' từ/ngày · ' + fmt(7 * goal) + ' từ/tuần.', 'sub'));
    }
    if (start > previous || !before?.length || !after?.length || !before.every(hasWords) || !after.every(hasWords)) {
      pace.append(p('Chưa đủ hai tuần liên tiếp có số từ ở từng buổi để so sánh tốc độ.', 'hint'));
    } else {
      const a = sum(before, 'wordsLearned'), b = sum(after, 'wordsLearned');
      const diff = b - a;
      const label = diff === 0 ? 'Giữ nguyên nhịp học' :
        (diff > 0 ? 'Nhanh hơn ' : 'Chậm hơn ') + fmt(Math.abs(diff)) + ' lượt từ/tuần';
      pace.append(el('strong', '', label), p(weekLabel(recent) + ' ghi nhận ' + fmt(b) + ' lượt trong ' +
        after.length + ' buổi, so với ' + fmt(a) + ' lượt trong ' + before.length + ' buổi của tuần ' +
        weekLabel(previous) + '.', 'sub'));
    }
    pace.append(p('Chỉ cộng lượt từ trong các buổi được báo cáo. Từ ôn lại có thể được tính nhiều lần.', 'hint'));
    return pace;
  }

  function wordDetails() {
    const weeks = weeklyRecords(lessons);
    const list = div('fo-weeks');
    for (const [start, rows] of [...weeks].reverse()) {
      const measured = rows.filter(hasWords);
      const a = sum(measured, 'wordsLearned'), b = sum(measured, 'wordsAssigned');
      const summary = el('summary', '', span('', weekLabel(start)),
        span('fo-result ' + tone(a, b), b ? fraction(a, b) + ' · ' + percent(a, b) : unrecorded), icon('down'));
      const detail = el('details', 'fo-week', summary, ...rows.slice().reverse().map(s => {
        if (!hasWords(s)) return sessionLink(s, unrecorded);
        const { wordsLearned: n, wordsAssigned: total } = s;
        return sessionLink(s, fraction(n, total) + ' · ' + percent(n, total), tone(n, total));
      }));
      detail.open = !list.childElementCount;
      list.append(detail);
    }
    return div('fo-breakdown', weeklyPace(weeks), list);
  }

  const panel = div('panel fo-detail');
  panel.id = 'fo-details';
  panel.hidden = true;
  const stats = div('fo-stats');
  function metric(symbol, label, n, total, caption, render) {
    const control = button('panel fo-metric fo-' + symbol + ' ' + tone(n, total), () => {
      const show = control.getAttribute('aria-expanded') !== 'true';
      for (const b of stats.children) if (!b.disabled) b.setAttribute('aria-expanded', String(show && b === control));
      panel.hidden = !show;
      panel.replaceChildren();
      if (show) panel.append(el('h2', 'section-title', icon(symbol), label), render());
    }, span('fo-label', icon(symbol), label, !!total && icon('down')),
    el('strong', total ? 'fo-rate' : 'fo-unknown', percent(n, total)), span('sub', caption));
    if (total) {
      control.setAttribute('aria-expanded', 'false');
      control.setAttribute('aria-controls', panel.id);
    } else control.disabled = true;
    stats.append(control);
  }
  metric('tasks', 'Bài tập về nhà', complete, assigned.length,
    assigned.length ? fraction(complete, assigned.length) + ' buổi hoàn thành bài cũ' : 'Chưa có kết quả bài cũ',
    () => div('fo-list', p('Chỉ tính buổi có kết quả bài đã giao. Bài làm một phần chưa tính là hoàn thành.', 'muted'),
      ...assigned.slice().reverse().map(s => sessionLink(s, homework[s.homeworkStatus]))));
  metric('calendar', 'Chuyên cần', present, checked.length,
    checked.length ? fraction(present, checked.length) + ' buổi tham gia' : 'Chưa có điểm danh',
    () => div('fo-list', p(arrivals(checked).map(({label,n})=>label + ' ' + fmt(n) + ' buổi').join(' · '), 'group-name'),
      p('Chuyên cần tính theo số buổi tham gia. Buổi đã học được tính đúng giờ trừ khi có ghi nhận muộn giờ.', 'muted'),
      ...checked.slice().reverse().map(s => sessionLink(s, attendance[s.attendance]))));
  metric('book', 'Từ vựng', learned, target,
    target ? fraction(learned, target) + ' lượt từ đã học · ' + words.length + ' buổi' : 'Chưa có số từ đã học và được giao',
    wordDetails);

  const latest = lessons.slice().reverse().flatMap(s => s.assessments.map(a => ({ s, a })));
  const order = new Map(lessons.map((s, i) => [s, i]));
  function skillRow(key, name) {
    const groups = seriesFor(latest.filter(({ a }) => a.skill === key));
    const group = groups.sort((a, b) => order.get(b.points.at(-1).s) - order.get(a.points.at(-1).s))[0];
    const track = span('fo-track');
    let score = unrecorded, trend = '', date = '';
    if (group) {
      const { a, points } = group;
      const last = points.at(-1);
      score = fraction(last.value, a.max);
      date = shortDate(last.s.date);
      const bar = span('fo-bar');
      bar.style.width = (last.value / a.max * 100) + '%';
      track.append(bar);
      if (points.length === 6) {
        const delta = Math.round((sum(points.slice(3), 'value') - sum(points.slice(0, 3), 'value')) / 3 * 100) / 100;
        trend = delta === 0 ? 'Không đổi' : (delta > 0 ? 'Tăng ' : 'Giảm ') + fmt(Math.abs(delta)) + ' điểm';
      } else trend = points.length + '/6 buổi';
    }
    const row = button('fo-skill ' + key, () => openSkill(key, group?.key),
      span('skill-icon ' + key, icon(key)), span('fo-copy', span('', name), span('sub', date)),
      track, span('fo-value', score, trend && span('sub', trend)), icon('next'));
    if (group) row.title = (group.a.label || name) + ' · ' + stamp(group.points.at(-1).s);
    return row;
  }
  const scores = card('trend', 'Bốn kỹ năng',
    ...Object.entries(skills).map(([key, name]) => skillRow(key, name)),
    p('Điểm tự làm gần nhất theo nhóm bài. Xu hướng so trung bình 3 buổi gần nhất với 3 buổi trước cùng điều kiện.', 'hint rule'));

  const recent = lessons.slice(-6);
  const focus = card('star', 'Mức độ tập trung');
  if (recent.some(s => focusLabels[s.focus])) {
    const bars = recent.map(s => {
      const label = focusLabels[s.focus];
      const bar = span('fo-column');
      if (label) bar.style.height = (s.focus / 4 * 100) + '%';
      const b = button('fo-focus-item', () => goToSession(s), span('', label ? s.focus : '–'),
        span('fo-axis', bar), span('', shortDate(s.date)));
      b.title = stamp(s) + ' · ' + (label || unrecorded);
      b.setAttribute('aria-label', b.title);
      return b;
    });
    focus.append(div('fo-focus', ...bars), div('fo-key hint', ...focusLabels.slice(1)
      .map((label, i) => span('', el('strong', '', i + 1), label))));
    if (recent.some(s => !focusLabels[s.focus])) focus.append(p('Dấu gạch ngang là buổi chưa ghi nhận.', 'hint'));
  } else focus.append(p(unrecorded + ' trong các buổi gần nhất.', 'muted'));
  return div('fo-overview', stats, panel, div('progress-grid', scores, focus));
}
