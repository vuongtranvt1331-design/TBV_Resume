const unknown = ['Chưa ghi nhận', 'neutral'];
const homework = new Map([
  ['complete', ['Hoàn thành', 'good']],
  ['partial', ['Một phần', 'partial']],
  ['missing', ['Thiếu', 'partial']],
  ['incomplete', ['Chưa hoàn thành', 'low']],
  ['not_submitted', ['Chưa nộp', 'low']],
  ['not_assigned', ['Chưa giao', 'neutral']]
]);

function words({ wordsLearned: learned, wordsAssigned: assigned }, fmt) {
  if (!Number.isSafeInteger(learned) || !Number.isSafeInteger(assigned) ||
      assigned <= 0 || learned < 0 || learned > assigned) return unknown;
  const ratio = learned / assigned;
  const value = fmt(ratio * 100) + '% (' + fmt(learned) + '/' + fmt(assigned) + ')';
  return [value, ratio >= .8 ? 'good' : ratio >= .5 ? 'partial' : 'low'];
}

const monthOf = s => s.date?.slice(0, 7) || '';
const monthName = key => key ? 'Tháng ' + key.slice(5) + '/' + key.slice(0, 4) : 'Tất cả các tháng';
const missed = s => ['cancelled', 'excused', 'absent'].includes(s.attendance);

export function lessonTimeline({
  sessions, selected = null, month = '', chooseMonth, onSelect, editSample, renderBody,
  wasTaught, attendance, arrivals, lessonName, stamp, el, div, span, p, icon, button, fmt, fullDate, empty
}) {
  if (!sessions.length) return empty('Chưa có buổi học nào.');
  const newestFirst = sessions.slice().reverse();
  const months = [...new Set(newestFirst.map(monthOf).filter(Boolean))];
  const dated = newestFirst.filter(s => s.date && (!month || monthOf(s) === month));
  const undated = month ? [] : newestFirst.filter(s => !s.date);
  const select = el('select');
  select.id = 'monthPicker';
  select.setAttribute('aria-label', 'Lọc buổi học theo tháng');
  for (const key of ['', ...months]) {
    const option = el('option', '', monthName(key));
    option.value = key;
    option.selected = key === month;
    select.append(option);
  }
  select.addEventListener('change', () => {
    chooseMonth(select.value);
    document.getElementById('monthPicker')?.focus({ preventScroll: true });
  });
  const visible = dated.concat(undated);
  const times = arrivals(visible);
  const away = visible.filter(missed).length;
  const result = div('lesson-list',
    div('lesson-filter',
      div('picker', icon('calendar'), span('', monthName(month)), icon('down'), select),
      div('lesson-count',
        ...times.map(({key,label,n})=>span('arrival-'+key, label, el('strong','',fmt(n)))),
        away > 0 && span('lesson-away', 'Nghỉ ' + fmt(away) + ' buổi'))));
  if (!visible.length) result.append(empty('Không có buổi học trong tháng này.'));

  function metric(symbol, name, [value, tone]) {
    return div('lesson-metric ' + tone, span('', icon(symbol), name), el('strong', '', value));
  }

  let closeCurrent;
  function entry(s, index) {
    const compact = missed(s) || !wasTaught(s) || s.beforeHandover;
    const date = s.date && el('time', 'lesson-date', fullDate(s.date));
    if (date) date.dateTime = s.date;
    const header = div('lesson-head',
      el('h2', '', lessonName(s)), date,
      s.slot && !s.beforeHandover && span('time', icon('time'), s.slot),
      span('attendance', span('badge ' + s.attendance, attendance[s.attendance] || attendance.unknown)));
    const summary = div('lesson-summary', header);
    const article = el('article', 'lesson-entry', summary);
    if (compact) {
      article.classList.add('is-compact');
      if (s.beforeHandover && !missed(s) && homework.has(s.homeworkStatus)) {
        summary.append(metric('tasks', 'BTVN cũ', homework.get(s.homeworkStatus)));
      }
      if (s.comment) summary.append(p(s.comment, 'lesson-note'));
      return article;
    }

    if (s.unit || s.topic) {
      summary.append(el('h3', 'lesson-topic', s.unit && span('unit', s.unit), s.topic !== s.unit && s.topic));
    }
    summary.append(div('lesson-metrics',
      metric('tasks', 'BTVN cũ', homework.get(s.homeworkStatus) || unknown),
      metric('book', 'Từ vựng', words(s, fmt))));

    const details = div('lesson-details');
    details.id = 'lessonDetails-' + index;
    const label = span('');
    const toggle = button('lesson-toggle', () => {
      const opening = details.hidden;
      if (opening) closeCurrent?.();
      setOpen(opening);
      onSelect(opening ? s : null);
      // Collapsing an earlier card can shift the clicked lesson above the viewport.
      if (opening && article.getBoundingClientRect().top < 62) article.scrollIntoView?.({ block: 'start' });
    }, label, icon('down'));
    toggle.setAttribute('aria-controls', details.id);
    const edit = s === sessions.at(-1) && button('jump sample-edit', () => editSample(s), icon('note'), 'Sửa thử nhận xét và bài tập');
    summary.append(div('lesson-foot', s.comment && p(s.comment, 'lesson-note'), edit, toggle));
    article.append(details);
    function setOpen(open) {
      if (open) {
        details.append(renderBody(s));
        closeCurrent = () => setOpen(false);
      } else if (details.hasChildNodes()) {
        details.replaceChildren();
        closeCurrent = null;
      }
      details.hidden = !open;
      if (edit) edit.hidden = !open;
      article.classList.toggle('is-open', open);
      label.textContent = open ? 'Thu gọn' : 'Xem thêm';
      toggle.setAttribute('aria-label', label.textContent + ' ' + stamp(s));
      toggle.setAttribute('aria-expanded', String(open));
    }
    setOpen(selected === s || (s.id != null && selected?.id === s.id));
    return article;
  }
  dated.forEach((s, i) => result.append(entry(s, i)));
  if (undated.length) {
    result.append(el('h2', 'lesson-undated', 'Trước bàn giao · Chưa ghi ngày'));
    undated.forEach((s, i) => result.append(entry(s, dated.length + i)));
  }
  return result;
}
