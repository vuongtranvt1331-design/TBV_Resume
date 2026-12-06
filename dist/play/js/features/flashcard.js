import { interfaceText } from './interface-text.js';
import { studyLanguage, studyName } from '../core/study-language.js';
import { context } from '../core/context.js';
import { idbGet, updateMetadata } from '../core/idb-manager.js';
import { exampleSourceUrl, newId, normalizeTerm, recallLevelFor } from '../core/vocabulary.js';
import { scheduleReview, selectPracticeWords, shufflePracticeWords, calendarDay, isDailyPracticeWord, isDue, isNewWord } from '../core/srs.js';
import { loadSettings, saveSettings } from '../core/settings.js';
import { pronunciation } from '../core/pronunciation.js';
import { targetSegments, clozeText, matchesRecallAnswer } from '../core/recall-utils.js';
import { CARD_BLANK, cardStatus, fillCardBlanks } from '../utils/vocabulary-card.js';
import { bindMenuScrollDismiss, trackIntentionalClicks } from '../utils/intentional-click.js';
const $ = id => document.getElementById(id);
let session = null, generation = 0, busy = false, loading = false, refreshRequested = false, dailyLimitReached = false, canContinue = false;
let nextRetryAt = 0;
let writes = Promise.resolve(), rollover, lastSpokenEntry = '', lastRenderedEntry = '', lastFocusedEntry = '';
const clone = value => JSON.parse(JSON.stringify(value));
const ledgerKey = (user, day) => `practice:v2:${encodeURIComponent(user)}:${day}`;
const activePointerKey = user => `session:active:${encodeURIComponent(user)}`;
const scopeKey = (user, day, scope) => `session:v2:${JSON.stringify([user, day, ...scope])}`;
const scopePointerKey = (user, scope) => `session:scope:${JSON.stringify([user, ...scope])}`;
const currentScope = () => [context.reviewMode, context.activeTopic, context.activeSpecialCollection];
const actionsBlocked = () => busy || loading;
const practiceIsVisible = card => card && $('view-review')?.classList.contains('hidden') === false && !card.closest('[inert]');
const entry = (wordId, repeat = false) => ({ wordId, entryId: newId(), revealed: false, graded: false, ...(repeat && { repeat }) });
const limitFields = { 'setting-daily-new-limit': 'dailyNewLimit', 'setting-daily-review-limit': 'dailyReviewLimit' };
export function getSessionState() { return session && clone(session); }
function syncLegacyState() {
  const byId = new Map(context.wordsData.map(word => [word.id, word]));
  context.activeSessionWords = session ? session.cardQueue.map(item => byId.get(item.wordId)).filter(Boolean) : [];
  context.sessionCurrentIndex = session?.queueIndex || 0;
  context.sessionCompleted = !!session && session.queueIndex >= session.cardQueue.length;
  const remaining = new Set();
  for (const item of session?.cardQueue.slice(session.queueIndex) ?? []) {
    if (!item.graded && byId.has(item.wordId)) remaining.add(item.wordId);
  }
  setText('badge-review-count', remaining.size);
}
function persist(next) {
  const ticket = generation;
  const expected = next.sessionVersion || 0;
  next.sessionVersion = expected + 1;
  const snapshot = clone(next);
  writes = writes.catch(() => {}).then(() => {
    if (ticket !== generation || snapshot.username !== context.currentUser) return;
    return updateMetadata([snapshot.key], values => {
      if ((values[snapshot.key]?.sessionVersion || 0) !== expected) throw new Error('This session changed in another tab. Reload this card.');
      return { records: [snapshot], result: snapshot };
    });
  });
  return writes;
}
function notifyFailure(error) { console.error(error); context.showToast(error.message || 'Could not save practice progress.', 'error'); }
export function resetForUser() {
  generation++; session = null; busy = false; loading = false; refreshRequested = false;
  dailyLimitReached = false; canContinue = false; nextRetryAt = 0;
  const checkMore = $('btn-session-restart');
  if (checkMore) checkMore.disabled = false;
  lastSpokenEntry = ''; lastRenderedEntry = ''; lastFocusedEntry = '';
  context.SoundManager?.stopPracticeCue();
  pronunciation.cancel(); clearTimeout(rollover);
  for (const id of ['recall-answer-input', 'fc-front-word', 'fc-word-meta', 'fc-front-phonetic', 'fc-front-context',
    'fc-prompt-collocations', 'fc-answer-target', 'fc-answer-pos', 'fc-back-phonetic',
    'fc-back-meaning', 'fc-answer-context', 'fc-back-synonyms-list', 'fc-collocations', 'fc-usage-notes', 'recall-feedback']) {
    const element = $(id);
    if (element?.tagName === 'INPUT') element.value = '';
    else if (element) element.textContent = '';
  }
  renderActiveCard();
}
function matchingSessionKey(key, user, scope) {
  if (typeof key !== 'string' || !key.startsWith('session:v2:')) return false;
  try {
    const [owner, day, ...storedScope] = JSON.parse(key.slice('session:v2:'.length));
    return owner === user && /^\d{4}-\d{2}-\d{2}$/.test(day) && JSON.stringify(storedScope) === JSON.stringify(scope);
  } catch { return false; }
}
function adjustDirection(next, direction, activeWordId, wordsById) {
  if ((next.recallDirection || 'en-vi') === direction) return next;
  if (!activeWordId) return { ...next, recallDirection: direction };
  const active = wordsById.get(activeWordId);
  const target = normalizeTerm(active?.word);
  const meaning = direction === 'vi-en' ? normalizeTerm(active?.meaning) : '';
  const repeatsAnswer = wordId => {
    const word = wordsById.get(wordId);
    return wordId === activeWordId || (target && normalizeTerm(word?.word) === target) ||
      (meaning && normalizeTerm(word?.meaning) === meaning);
  };
  const history = next.cardQueue.slice(0, next.queueIndex);
  const remaining = [], deferred = [];
  for (const item of next.cardQueue.slice(next.queueIndex)) {
    if (item.graded) history.push(item);
    else if (repeatsAnswer(item.wordId)) deferred.push(item);
    else remaining.push(item);
  }
  if (!remaining.length && deferred.length) return next;
  const pending = [...remaining, ...deferred].map(item =>
    item.revealed || item.answerCorrect || item.answerAttempt || item.assisted
      ? { ...item, revealed: false, answerCorrect: false, answerAttempt: '', assisted: false }
      : item);
  return { ...next, recallDirection: direction, queueIndex: history.length, cardQueue: [...history, ...pending] };
}
function reconcileQueue(saved, words, candidates, { mode, repeat, day, direction, inClassMisses, priorityIds }) {
  const byId = new Map(words.map(word => [word.id, word]));
  const eligibleIds = new Set(candidates.map(word => word.id));
  const canQueue = word => word && (mode !== 'learning' || isDailyPracticeWord(word));
  const pendingMisses = [...new Set([...saved.pendingMisses.filter(id => {
    const word = byId.get(id);
    return canQueue(word) && !(word.lastGrade > 0);
  }), ...inClassMisses])];
  const seen = new Set(saved.cardQueue.filter(item => item.graded).map(item => item.wordId));
  const retained = new Set();
  const cardQueue = [];
  let queueIndex = 0;
  saved.cardQueue.forEach((item, index) => {
    const word = byId.get(item.wordId);
    if (!word || retained.has(item.wordId) || (!item.graded && seen.has(item.wordId))) return;
    if (index < saved.queueIndex) queueIndex++;
    else if (!item.graded && (!canQueue(word) || !eligibleIds.has(item.wordId) || (item.repeat && !repeat))) return;
    cardQueue.push(item);
    retained.add(item.wordId);
  });
  const queued = new Set(cardQueue.slice(queueIndex).filter(item => !item.graded).map(item => item.wordId));
  for (const id of eligibleIds) {
    if (!queued.has(id) && !seen.has(id)) { cardQueue.push(entry(id, repeat)); queued.add(id); }
  }
  if (priorityIds.length) {
    const priority = new Set(priorityIds);
    const tail = cardQueue.splice(queueIndex);
    const isPriority = item => !item.graded && priority.has(item.wordId);
    cardQueue.push(...tail.filter(isPriority), ...tail.filter(item => !isPriority(item)));
  }
  const activeWordId = saved.cardQueue[saved.queueIndex]?.wordId;
  const next = adjustDirection({ ...saved, day, ledgerKey: ledgerKey(saved.username, day), queueIndex, cardQueue, pendingMisses, inClassMisses },
    direction, activeWordId, byId);
  if (day === saved.day && next.recallDirection === saved.recallDirection && next.queueIndex === saved.queueIndex &&
      pendingMisses.length === saved.pendingMisses.length && pendingMisses.every((id, i) => id === saved.pendingMisses[i]) &&
      inClassMisses.length === (saved.inClassMisses?.length || 0) && inClassMisses.every((id, i) => id === saved.inClassMisses[i]) &&
      next.cardQueue.length === saved.cardQueue.length &&
      next.cardQueue.every((item, i) => item === saved.cardQueue[i])) return saved;
  return { ...next, sessionVersion: (saved.sessionVersion || 0) + 1 };
}
export async function startNewSession(options = {}) {
  const user = context.currentUser;
  if (!user) return;
  if (busy) { refreshRequested = true; return; }
  const requestedMisses = options.inClassMisses || [];
  const ticket = ++generation;
  const isCurrent = () => ticket === generation && user === context.currentUser;
  loading = true;
  try {
    if (options.restore) {
      const active = await idbGet('metadata', activePointerKey(user));
      if (!isCurrent()) return;
      if (active && (!active.username || active.username === user) && ['learning', 'review', 'favorites'].includes(active.mode)) {
        context.reviewMode = active.mode;
        context.activeTopic = typeof active.topic === 'string' ? active.topic : 'ALL';
        context.activeSpecialCollection = active.special === 'FAVORITES' ? active.special : null;
      }
    }
    await writes.catch(() => {});
    if (!isCurrent()) return;
    const now = Date.now(), day = calendarDay(now), scope = requestedMisses.length ? ['review', 'ALL', null] : currentScope();
    const [mode, topic, special] = scope;
    const key = scopeKey(user, day, scope), scopeId = scopePointerKey(user, scope), dayLedgerKey = ledgerKey(user, day);
    const pointer = await idbGet('metadata', scopeId);
    if (!isCurrent()) return;
    const savedKey = matchingSessionKey(pointer?.sessionKey, user, scope) ? pointer.sessionKey : key;
    const active = { key: activePointerKey(user), username: user, mode, topic, special };
    const next = await updateMetadata([...new Set([key, savedKey, dayLedgerKey])], values => {
      if (!isCurrent()) return { records: [], result: null };
      const words = context.wordsData.filter(word => word.username === user && !word.deleted);
      const saved = options.restartRound ? null : [values[savedKey], values[key]].find(record => record?.username === user && record.schemaVersion === 2 &&
        (record.day === day || record.queueIndex < record.cardQueue.length));
      const availableIds = new Set(words.map(word => word.id));
      const priorityIds = requestedMisses.filter(id => availableIds.has(id));
      if (requestedMisses.length && !priorityIds.length) return { records: [], result: null };
      let inClassMisses = [...new Set([...(saved?.inClassMisses || []), ...priorityIds])].filter(id => availableIds.has(id));
      const seen = new Set(saved?.cardQueue.filter(item => item.graded).map(item => item.wordId));
      const studied = new Set([...(saved?.studiedIds || []), ...seen]);
      const pending = saved?.cardQueue.slice(saved.queueIndex).filter(item => !item.graded && !seen.has(item.wordId)) || [];
      const preferredIds = pending.map(item => item.wordId);
      const settings = loadSettings(user), ledger = values[dayLedgerKey];
      const selectionOptions = { mode, topic, favorites: mode === 'favorites' || special === 'FAVORITES', now,
        ledger: !ledger?.username || ledger.username === user ? ledger : null, settings, preferredIds, randomize: true };
      const unseen = words.filter(word => !studied.has(word.id));
      const selection = selectPracticeWords(unseen, selectionOptions);
      let candidates = [...selection.fresh, ...selection.review];
      const repeatIds = new Set(pending.filter(item => item.repeat).map(item => item.wordId));
      const repeatOptions = { ...selectionOptions, repeat: true };
      const nextRound = selectPracticeWords(words, repeatOptions);
      let repeat = repeatIds.size > 0;
      if (repeat) {
        const resumed = selectPracticeWords(words.filter(word => repeatIds.has(word.id)), repeatOptions);
        candidates = resumed.review;
      }
      const finished = saved && !pending.length && saved.cardQueue.every(item => item.graded || !availableIds.has(item.wordId));
      const startingRound = finished && options.continueLearning && (candidates.length || nextRound.review.length);
      if (startingRound) inClassMisses = priorityIds;
      if (startingRound && !candidates.length) { candidates = nextRound.review; repeat = true; }
      const moreRounds = candidates.length > 0 || nextRound.review.length > 0;
      const repeatLimited = !moreRounds && nextRound.limited;
      const direction = settings.recallDirection;
      const previous = startingRound ? { ...saved, queueIndex: 0, cardQueue: [], pendingMisses: [], inClassMisses: [],
        studiedIds: [...studied], successfulIds: [], completedAttempts: 0, sessionId: `${encodeURIComponent(user)}:${newId()}` } : saved;
      candidates = shufflePracticeWords(candidates);
      const candidateIds = new Set(candidates.map(word => word.id));
      for (const id of inClassMisses) if (!seen.has(id) && !candidateIds.has(id)) {
        const word = words.find(word => word.id === id);
        candidates.push(word); candidateIds.add(id);
      }
      const result = previous ? reconcileQueue(previous, words, candidates, { mode, repeat, day, direction, inClassMisses, priorityIds }) : {
        key, scopeId, schemaVersion: 2, sessionId: `${encodeURIComponent(user)}:${newId()}`, username: user, day, ledgerKey: dayLedgerKey,
        cardQueue: candidates.map(word => entry(word.id, repeat)),
        queueIndex: 0, sessionVersion: (values[key]?.sessionVersion || 0) + 1, pendingMisses: inClassMisses, inClassMisses,
        completedAttempts: 0, successfulIds: [], studiedIds: [], createdAt: now, recallDirection: direction
      };
      const records = result === saved ? [] : [result];
      if (!options.refresh || result.key !== session?.key) records.push({ ...active, sessionKey: result.key }, { key: scopeId, username: user, sessionKey: result.key });
      return { records, result: { session: result, limited: selection.limited || repeatLimited, moreRounds, nextRetryAt: nextRound.nextRetryAt || 0, queued: priorityIds.length } };
    });
    if (!isCurrent() || !next) return 0;
    if (next.queued) {
      context.reviewMode = mode;
      context.activeTopic = topic;
      context.activeSpecialCollection = special;
      context.updateTopicDropdowns();
    }
    session = next.session;
    dailyLimitReached = next.limited;
    canContinue = next.moreRounds;
    nextRetryAt = next.nextRetryAt;
    clearTimeout(rollover);
    const midnight = new Date(); midnight.setHours(24, 0, 0, 20);
    rollover = setTimeout(() => { void startNewSession(); }, Math.max(0, Math.min(midnight.getTime(), nextRetryAt || Infinity) - Date.now()));
    return next.queued;
  } catch (error) {
    if (requestedMisses.length) throw error;
    if (isCurrent()) notifyFailure(error);
  }
  finally {
    if (isCurrent()) {
      loading = false; renderActiveCard(); renderSettings();
      runRequestedRefresh();
    }
  }
}
export function queueInClassMisses(ids, username) {
  if (!username || username !== context.currentUser) return 0;
  if (actionsBlocked()) throw new Error('Practice is still updating. Try again in a moment.');
  return startNewSession({ inClassMisses: [...new Set(ids)] });
}
export async function reconcileSession() {
  if (actionsBlocked()) { refreshRequested = true; return; }
  if (session?.username === context.currentUser) await startNewSession({ refresh: true });
}
function runRequestedRefresh() {
  if (refreshRequested) { refreshRequested = false; return reconcileSession(); }
}
function finishAction(ticket) {
  if (ticket !== generation) return;
  busy = false;
  if (refreshRequested) return runRequestedRefresh();
  renderActiveCard();
}
function current() { return session?.cardQueue[session.queueIndex]; }
function show(id, visible) { const element = $(id); if (element) { element.hidden = !visible; element.classList.toggle('hidden', !visible); } }
function setText(id, value) { if ($(id)) $(id).textContent = value; }
function reverseMode() { return session?.recallDirection === 'vi-en'; }
function setCardValue(id, value) {
  const element = $(id);
  element.textContent = value || interfaceText('empty');
  element.classList.toggle('vocab-card-empty', !value);
}
function cardExample(word, masked = false) {
  const example = fillCardBlanks(word.exampleSentence, word.word);
  if (!masked) return example;
  const prompt = word.clozeSentence?.includes(CARD_BLANK) ? word.clozeSentence : example;
  const cloze = clozeText(prompt, word.word, { inflections: true });
  return cloze.includes(CARD_BLANK) ? cloze : '';
}
function audibleExample(word, masked) {
  const sentence = cardExample(word, masked).replaceAll(CARD_BLANK, '…');
  return /[\p{L}\p{N}]/u.test(sentence) ? sentence : '';
}
function renderSentence(id, sentence, word, masked = false) {
  const container = $(id);
  setCardValue(id, sentence);
  if (!sentence) return;
  const parts = masked
    ? sentence.split(CARD_BLANK).flatMap((text, index) => index ? [{ text: CARD_BLANK, target: true }, { text }] : [{ text }])
    : targetSegments(sentence, word, { inflections: true });
  container.replaceChildren(...parts.map(part => {
    if (!part.target) return document.createTextNode(part.text);
    const mark = document.createElement('mark');
    mark.textContent = part.text;
    return mark;
  }));
}
// Inline text exposes one rectangle per line, independently of the IPA row.
function alignRecallMetadata(card) {
  for (const heading of card.querySelectorAll('.recall-lexical-heading')) {
    if (!heading.querySelector('.recall-lexical-meta:not([hidden])')) continue;
    const lines = heading.querySelector('.recall-lexical-word').getClientRects();
    if (lines.length) heading.classList.toggle('is-one-line', lines.length === 1);
  }
}
function renderCardFaces(card, word, item, reverse) {
  const revealed = item.revealed;
  const face = revealed ? 'answer' : 'prompt';
  if (card.dataset.recallFace !== face) card.querySelector('.recall-card-scroll').scrollTop = 0;
  card.dataset.recallFace = face;
  card.dataset.recallDirection = reverse ? 'vi-en' : 'en-vi';
  card.dataset.cardStatus = cardStatus(word);

  show('fc-prompt', !revealed);
  show('fc-answer', revealed);
  $('fc-answer').setAttribute('aria-hidden', String(!revealed));
  show('fc-back-meaning', !reverse);
  show('fc-answer-details', reverse);
  show('fc-back-example', reverse);
  show('fc-usage-field', !reverse);

  setText('card-num-front', `${session.queueIndex + 1} / ${session.cardQueue.length}`);
  setText('fc-front-word', reverse ? word.meaning : word.word);
  $('fc-front-word').lang = reverse ? 'vi' : studyLanguage;
  const pos = word.pos ? `(${word.pos})` : '';
  setText('fc-word-meta', reverse ? '' : pos);
  show('fc-word-meta', !reverse && !!pos);
  setText('fc-answer-pos', reverse ? pos : '');
  show('fc-answer-pos', reverse && !!pos);
  show('fc-prompt-meta', !reverse && Boolean(word.phonetic || pos));
  show('fc-answer-meta', reverse && Boolean(word.phonetic || pos));
  for (const id of ['fc-front-phonetic', 'fc-back-phonetic']) {
    setText(id, word.phonetic || '');
    show(id, !!word.phonetic && (id !== 'fc-front-phonetic' || !reverse));
  }
  for (const id of ['fc-front-context', 'fc-answer-context', 'fc-answer-target']) $(id).lang = studyLanguage;
  setText('fc-answer-target', reverse && revealed ? word.word : '');
  setText('fc-back-meaning', word.meaning);
  alignRecallMetadata(card);

  const example = cardExample(word);
  const phrases = (word.collocations || []).map(value => fillCardBlanks(value, word.word));
  const mask = value => clozeText(value, word.word, { inflections: true });
  const examplePrompt = cardExample(word, reverse);
  renderSentence('fc-front-context', examplePrompt, word.word, reverse);
  renderSentence('fc-answer-context', example, word.word);
  show('fc-prompt-phrases', reverse);
  renderSentence('fc-prompt-collocations', phrases.map(mask).filter(value => value.includes(CARD_BLANK)).join(' · '), word.word, true);
  setCardValue('fc-collocations', phrases.join(' · '));
  setCardValue('fc-back-synonyms-list', (word.synonyms || [word.synonym1, word.synonym2]).filter(Boolean).join(' · '));
  setCardValue('fc-usage-notes', word.usageNotes);

  const source = $('fc-answer-source'), sourceUrl = exampleSourceUrl(word.exampleSourceId);
  if (sourceUrl && example) {
    source.href = sourceUrl;
    const parent = $(reverse ? 'fc-back-example' : 'fc-prompt-example');
    if (source.parentElement !== parent) parent.append(source);
  } else source.removeAttribute('href');
  show('fc-answer-source', !!sourceUrl && !!example && (reverse ? revealed : !revealed));
  const exampleAudio = $('btn-fc-example-audio');
  if (exampleAudio) exampleAudio.disabled = actionsBlocked() || !audibleExample(word, reverse && !revealed);

  const feedback = reverse && revealed ? (item.answerCorrect === true ? 'Correct' : 'The answer is') : '';
  show('recall-feedback', !!feedback);
  setText('recall-feedback', feedback);
  $('recall-feedback').dataset.correct = String(item.answerCorrect === true);
}
function reviewingWrongAnswer(item) {
  return reverseMode() && item?.answerCorrect === false && Boolean(item.answerAttempt);
}
export function canGradeRecall(grade) {
  const item = current();
  return !actionsBlocked() && !!item?.revealed && !item.graded &&
    (!reverseMode() || grade === 0 || (grade === 1 && reviewingWrongAnswer(item)) || (item.answerCorrect === true && !item.assisted));
}
export function renderActiveCard() {
  syncLegacyState();
  updatePracticeScope();
  const card = $('practice-card');
  if (!card) return;
  const item = current(), word = item && context.wordsData.find(w => w.id === item.wordId);
  const level = word ? recallLevelFor(word) : null;
  for (let grade = 0; grade < 4; grade++) card.classList.toggle(`grade-${grade}`, (level ?? 1) === grade + 1);
  card.dataset.recallLevel = level == null ? 'new' : String(level);
  const visibleView = practiceIsVisible(card);
  const reverse = session ? reverseMode() : loadSettings(context.currentUser).recallDirection === 'vi-en';
  const renderedKey = word ? `${session.sessionId}:${item.entryId}:${reverse}` : '';
  if (lastRenderedEntry !== renderedKey) {
    context.SoundManager?.stopPracticeCue();
    pronunciation.cancel(); lastFocusedEntry = ''; lastRenderedEntry = renderedKey;
    const content = card.querySelector('.recall-card-scroll');
    if (content) content.scrollTop = 0;
    if ($('recall-answer-input')) $('recall-answer-input').value = '';
  }
  show('practice-card', !!word); show('retrieval-controls', !!word); show('card-empty-state', !word);
  show('btn-adjust-daily-limits', !word && dailyLimitReached);
  show('btn-session-continue', !word && canContinue);
  setText('session-continue-label', context.reviewMode === 'review' ? 'Review again' : 'Study again');
  renderRecallSelector(reverse ? 'vi-en' : 'en-vi');
  if (!word) {
    pronunciation.cancel();
    setText('empty-state-title', dailyLimitReached && !canContinue ? 'Daily limit reached' : session?.cardQueue.length ? 'Practice complete' : 'No cards ready in this view');
    setText('empty-state-subtitle', canContinue ?
      context.reviewMode === 'review' ? 'Start another round with these words. Repeated reviews do not use additional daily slots.' :
        'Start another round with words you have already studied.' :
      nextRetryAt ? 'Missed words will be available again at ' + new Date(nextRetryAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + '.' :
      dailyLimitReached ? 'Raise the limit for new words or reviews, or clear it for unlimited practice. Your daily limit resets each day.' :
      context.reviewMode === 'review' ? 'No reviews are due in this selection. You can switch to Daily practice for new words.' :
      context.reviewMode === 'learning' ? 'Choose another topic, add words, or open Due Reviews to check for scheduled reviews.' :
      'Check for newly due cards, choose another topic, or add new words.');
    show('empty-state-subtitle', true); show('session-stats-box', !!session?.cardQueue.length);
    setText('stat-known-count', session?.successfulIds.length || 0); setText('stat-unknown-count', session?.pendingMisses.length || 0);
    return;
  }
  const focusWasOnPrompt = document.activeElement === $('fc-front-word-button');
  renderCardFaces(card, word, item, reverse);
  const inputVisible = reverse && !item.revealed && !item.graded;
  show('reverse-recall-form', inputVisible);
  $('recall-answer-input').disabled = actionsBlocked(); $('reverse-recall-form').querySelector('button').disabled = actionsBlocked();
  const flip = $('btn-fc-reveal'), flipLabel = item.revealed ? 'Hide answer (Space)' : 'Flip card (Space)';
  flip.disabled = actionsBlocked() || (reviewingWrongAnswer(item) && !item.graded);
  flip.setAttribute('aria-label', flipLabel); flip.title = flipLabel;
  flip.setAttribute('aria-expanded', String(!!item.revealed));
  if (focusWasOnPrompt && item.revealed && !flip.disabled) flip.focus({ preventScroll: true });
  const wordButton = $('fc-front-word-button');
  wordButton.disabled = flip.disabled;
  wordButton.title = flipLabel;
  wordButton.setAttribute('aria-expanded', String(!!item.revealed));
  for (const id of ['btn-fc-fav', 'btn-fc-sound', 'btn-fc-edit', 'btn-fc-delete']) $(id).disabled = actionsBlocked();
  for (const button of document.querySelectorAll('[data-recall-grade]')) {
    button.hidden = inputVisible || Boolean(item.graded) || (reviewingWrongAnswer(item) && Number(button.dataset.recallGrade) > 1);
    button.disabled = !canGradeRecall(Number(button.dataset.recallGrade));
  }
  $('btn-fc-previous').disabled = actionsBlocked() || adjacentCardIndex(-1) < 0;
  $('btn-fc-next').hidden = !item.graded;
  $('btn-fc-next').disabled = actionsBlocked();
  updateCardFavoriteVisual(word.isFavorite);
  if (visibleView && !reverse && lastSpokenEntry !== renderedKey) {
    lastSpokenEntry = renderedKey;
    if (loadSettings(context.currentUser).autoPronounce) void pronunciation.say(word);
  }
  if (!inputVisible) lastFocusedEntry = '';
  if (visibleView && inputVisible && !actionsBlocked() && lastFocusedEntry !== renderedKey) {
    $('recall-answer-input').focus({ preventScroll: true });
    if (document.activeElement === $('recall-answer-input')) lastFocusedEntry = renderedKey;
  }
}
export async function setRecallDirection(direction) {
  const user = context.currentUser;
  if (!user || !['en-vi', 'vi-en'].includes(direction)) return;
  if (actionsBlocked()) { renderActiveCard(); renderSettings(); return; }
  busy = true;
  const ticket = generation;
  try {
    if (session) {
      const byId = new Map(context.wordsData.map(word => [word.id, word]));
      const next = adjustDirection(session, direction, current()?.wordId, byId);
      if ((next.recallDirection || 'en-vi') !== direction) {
        context.showToast('Finish the current word before switching direction.');
        return;
      }
      if (next !== session) {
        await persist(next);
        if (ticket !== generation) return;
        session = next;
      }
    }
    saveSettings(user, { ...loadSettings(user), recallDirection: direction });
  } catch (error) { if (ticket === generation) notifyFailure(error); }
  finally { finishAction(ticket); if (ticket === generation) renderSettings(); }
}
export async function submitReverseAnswer() {
  const item = current(), word = context.wordsData.find(w => w.id === item?.wordId);
  if (!reverseMode() || actionsBlocked() || !word || item.revealed || item.graded) return;
  const answer = $('recall-answer-input').value;
  if (!answer.trim()) { $('recall-answer-input').focus(); return; }
  const correct = matchesRecallAnswer(answer, word);
  if (!correct || !loadSettings(context.currentUser).autoPronounce) context.SoundManager?.preparePracticeCue();
  busy = true;
  const ticket = generation, user = context.currentUser, navigation = context.navigationGeneration, next = clone(session);
  Object.assign(next.cardQueue[next.queueIndex], { revealed: true, answerCorrect: correct, answerAttempt: answer });
  try { await persist(next); if (ticket === generation && user === context.currentUser) session = next; }
  catch (error) { if (ticket === generation) notifyFailure(error); }
  finally { finishAction(ticket); }
  if (ticket !== generation || session !== next || user !== context.currentUser ||
      navigation !== context.navigationGeneration || !practiceIsVisible($('practice-card'))) return;
  if (loadSettings(user).autoPronounce && correct) {
    if (!document.hidden) void pronunciation.say(word);
  } else {
    void context.SoundManager?.playPracticeCue(correct ? 'correct' : 'retry', () =>
      session === next && user === context.currentUser && navigation === context.navigationGeneration &&
      practiceIsVisible($('practice-card')));
  }
  document.querySelector(`[data-recall-grade="${!correct || current().assisted ? 0 : 2}"]`)?.focus({ preventScroll: true });
}
async function useWordHint(action) {
  const item = current(), word = context.wordsData.find(w => w.id === item?.wordId); if (!word || actionsBlocked()) return;
  if (reverseMode() && !item.revealed && !item.graded && !item.assisted) {
    busy = true; const ticket = generation, next = clone(session); next.cardQueue[next.queueIndex].assisted = true;
    try { await persist(next); if (ticket === generation) { session = next; action(word); } }
    catch (error) { if (ticket === generation) notifyFailure(error); }
    finally { finishAction(ticket); }
  } else action(word);
}
export function replayCurrentAudio() { return useWordHint(playAudio); }
function readCurrentExample() {
  const item = current();
  if (!item || actionsBlocked() || !practiceIsVisible($('practice-card'))) return;
  const word = context.wordsData.find(word => word.id === item.wordId);
  const example = word && audibleExample(word, reverseMode() && !item.revealed);
  if (example) {
    context.SoundManager?.stopPracticeCue();
    const onUnavailable = () => context.showToast('Example audio is unavailable in this browser.', 'error');
    if (!pronunciation.sayExample(example, { onUnavailable })) onUnavailable();
  }
}
export async function revealCard() {
  if (actionsBlocked() || !current() || (reviewingWrongAnswer(current()) && !current().graded)) return;
  if (session.day !== calendarDay()) { await startNewSession(); return; }
  busy = true; const ticket = generation, next = clone(session);
  const item = next.cardQueue[next.queueIndex];
  if (reverseMode() && !item.graded && !item.revealed && !item.answerCorrect) item.assisted = true;
  item.revealed = !item.revealed;
  try { await persist(next); if (ticket === generation) session = next; }
  catch (error) { if (ticket === generation) notifyFailure(error); }
  finally { finishAction(ticket); }
}
export async function gradeRecall(grade) {
  const item = current();
  if (actionsBlocked() || !item || item.graded || ![0, 1, 2, 3].includes(grade)) return;
  if (!canGradeRecall(grade)) return;
  if (session.day !== calendarDay()) { await startNewSession(); return; }
  const word = context.wordsData.find(w => w.id === item.wordId); if (!word) return;
  const navigation = context.navigationGeneration;
  if (session.queueIndex === session.cardQueue.length - 1) context.SoundManager?.preparePracticeCue();
  busy = true; renderActiveCard();
  const ticket = generation, user = context.currentUser, next = clone(session), graded = next.cardQueue[next.queueIndex];
  let finishedRound = false;
  try {
    await writes.catch(() => {});
    if (ticket !== generation || user !== context.currentUser) return;
    const now = Date.now();
    if (next.day !== calendarDay(now)) { refreshRequested = true; return; }
    const kind = isNewWord(word) ? 'new' : 'review';
    const settings = loadSettings(user);
    const limit = (kind === 'new' ? settings.dailyNewLimit : settings.dailyReviewLimit) ?? null;
    const retry = next.inClassMisses?.includes(word.id) === true;
    const repeat = kind === 'review' && !retry && graded.repeat === true;
    const earlyReview = kind === 'review' && !retry && context.reviewMode === 'learning' && !isDue(word, now);
    const scheduled = scheduleReview(word, grade, now, { earlyReview, inDueReview: context.reviewMode === 'review' });
    graded.graded = true; graded.grade = grade; graded.revealed = true; next.completedAttempts++;
    if (grade === 0) {
      if (!next.pendingMisses.includes(word.id)) next.pendingMisses.push(word.id);
    } else {
      next.pendingMisses = next.pendingMisses.filter(id => id !== word.id);
      if (next.inClassMisses) next.inClassMisses = next.inClassMisses.filter(id => id !== word.id);
      if (!next.successfulIds.includes(word.id)) next.successfulIds.push(word.id);
    }
    next.queueIndex++;
    const ledger = { key: next.ledgerKey, username: user, recallAttempt: {
      wordId: word.id, success: grade > 0, kind, limit, retry, extraReview: earlyReview || repeat, repeat, reportedAt: now
    } };
    // No cloud wait: the word, outbox record and exact next card are one commit.
    await context.commitVocabularyChanges([{ id: word.id, patch: { ...scheduled, lastRecallDirection: next.recallDirection || 'en-vi' }, expectedVersion: word }], [next, ledger], user);
    if (ticket !== generation || user !== context.currentUser) return;
    session = next; context.recordLearningActivity('recall_attempt');
    finishedRound = !current();
    if (finishedRound) refreshRequested = true;
  } catch (error) {
    if (ticket !== generation) return;
    if (error?.code === 'daily-limit' || error?.code === 'daily-review-complete') {
      refreshRequested = true;
      context.showToast(error.message, 'error');
      try { await context.refreshVocabulary(user); }
      catch (refreshError) { console.warn('Could not refresh daily practice vocabulary:', refreshError); }
    } else notifyFailure(error);
  }
  finally { await finishAction(ticket); }
  if (finishedRound) {
    void context.SoundManager?.playPracticeCue('complete', () =>
      session?.sessionId === next.sessionId && !current() && user === context.currentUser &&
      navigation === context.navigationGeneration && practiceIsVisible($('practice-card')));
  }
}
function adjacentCardIndex(offset) {
  return session.queueIndex + offset;
}
async function stepCard(offset) {
  if (actionsBlocked() || !session) return;
  const index = adjacentCardIndex(offset);
  if (index < 0) return;
  busy = true; const ticket = generation, next = clone(session); next.queueIndex = index;
  try {
    await persist(next);
    if (ticket === generation) {
      session = next;
      if (!current()) refreshRequested = true;
    }
  }
  catch (error) { if (ticket === generation) notifyFailure(error); }
  finally { await finishAction(ticket); }
}
export function previousCard() { if (session?.queueIndex > 0) return stepCard(-1); }
function continueCard() { if (current()?.graded) return stepCard(1); }
async function deleteCurrentWord() {
  const item = current(), user = context.currentUser, ticket = generation;
  const word = context.wordsData.find(record => record.id === item?.wordId && record.username === user);
  if (actionsBlocked() || !word || !window.confirm('Delete this vocabulary item?') || ticket !== generation) return;
  busy = true;
  renderActiveCard();
  const next = clone(session);
  next.queueIndex = next.cardQueue.slice(0, next.queueIndex).filter(entry => entry.wordId !== word.id).length;
  next.cardQueue = next.cardQueue.filter(entry => entry.wordId !== word.id);
  next.pendingMisses = next.pendingMisses.filter(id => id !== word.id);
  if (next.inClassMisses) next.inClassMisses = next.inClassMisses.filter(id => id !== word.id);
  try {
    await context.commitVocabularyChanges([{ id: word.id, type: 'DELETE', expectedVersion: word }], [next], user);
    if (ticket === generation && user === context.currentUser) {
      session = next;
      context.updateTopicDropdowns();
      context.showToast('Word deleted.');
    }
  } catch (error) { if (ticket === generation) notifyFailure(error); }
  finally { finishAction(ticket); }
}
export function isWordEligibleForReview(word) { return isDue(word); }
export function updateCardFavoriteVisual(favorite) {
  $('btn-fc-fav')?.setAttribute('aria-pressed', String(favorite));
}
export function updateQuickCollectionButtonsUI() {}
export function playAudio(word) {
  context.SoundManager?.stopPracticeCue();
  context.recordLearningActivity('audio_pronounce');
  return pronunciation.say(word, { onUnavailable: () => context.showToast('Word audio is unavailable in this browser.', 'error') });
}
export function pausePracticeAudio() {
  lastFocusedEntry = '';
  context.SoundManager?.stopPracticeCue();
  pronunciation.cancel();
}
function updatePracticeScope() {
  for (const [id, mode] of [['btn-mode-learning', 'learning'], ['btn-mode-review', 'review'], ['btn-bottom-fav', 'favorites']]) $(id)?.setAttribute('aria-pressed', String(context.reviewMode === mode));
  setText('review-selected-topic-label', interfaceText('Topic') + ': ' + (context.activeTopic === 'ALL' ? interfaceText('All topics') : context.activeTopic));
}
export function renderReviewTopicUpwardMenu(topics) {
  const list = $('review-topic-options-list'); if (!list) return; list.replaceChildren();
  for (const topic of ['ALL', ...topics]) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'topic-choice'; button.textContent = topic === 'ALL' ? interfaceText('All topics') : topic;
    button.addEventListener('click', () => { context.activeTopic = topic; $('review-topic-upward-menu').classList.add('hidden'); context.updateTopicDropdowns(); void startNewSession(); });
    list.append(button);
  }
  setText('review-topic-menu-count', `${topics.length} topics`);
}
function renderRecallSelector(direction) {
  const selector = $('recall-direction');
  if (!selector) return;
  selector.disabled = actionsBlocked() || !context.currentUser;
  for (const option of selector.querySelectorAll('input[name="recall-direction"]')) {
    option.checked = option.value === direction;
  }
}
export function renderSettings() {
  const settings = loadSettings(context.currentUser);
  if ($('setting-auto-pronounce')) $('setting-auto-pronounce').checked = settings.autoPronounce;
  if ($('setting-sound-effects')) $('setting-sound-effects').checked = settings.soundEffects;
  for (const [id, field] of Object.entries(limitFields)) {
    const input = $(id);
    if (input && input !== document.activeElement) input.value = settings[field] ?? '';
  }
  renderRecallSelector(session ? (session.recallDirection || 'en-vi') : settings.recallDirection);
}
export function setupPracticeControls() {
  $('btn-fc-reveal')?.addEventListener('click', () => void revealCard());
  const card = $('practice-card'), content = card.querySelector('.recall-card-content');
  const alignMetadata = () => alignRecallMetadata(card);
  if (window.ResizeObserver) {
    const observer = new window.ResizeObserver(alignMetadata);
    for (const heading of card.querySelectorAll('.recall-lexical-heading')) observer.observe(heading);
  }
  document.fonts?.ready.then(alignMetadata);
  const isIntentionalClick = trackIntentionalClicks(content, target => {
    const control = target.closest('form,button,a,input,select,textarea,[contenteditable]');
    return !control || control.id === 'fc-front-word-button' ? content : null;
  });
  content.addEventListener('click', event => { if (isIntentionalClick(event)) void revealCard(); });
  $('btn-fc-previous')?.addEventListener('click', () => void previousCard());
  $('btn-fc-next')?.addEventListener('click', () => void continueCard());
  for (const button of document.querySelectorAll('[data-recall-grade]')) button.addEventListener('click', () => void gradeRecall(Number(button.dataset.recallGrade)));
  $('btn-fc-sound')?.addEventListener('click', () => void replayCurrentAudio());
  $('btn-fc-example-audio')?.addEventListener('click', readCurrentExample);
  $('btn-fc-edit')?.addEventListener('click', () => void useWordHint(word => {
    if (!$('view-review').classList.contains('hidden') && !card.closest('[inert]')) context.openWordEditor(word);
  }));
  $('btn-fc-delete')?.addEventListener('click', () => void deleteCurrentWord());
  $('btn-fc-fav')?.addEventListener('click', () => {
    if (!current() || actionsBlocked()) return;
    const ticket = generation;
    context.toggleWordFavorite(current().wordId).catch(error => { if (ticket === generation) notifyFailure(error); });
  });
  for (const [id, mode] of [['btn-mode-learning', 'learning'], ['btn-mode-review', 'review'], ['btn-bottom-fav', 'favorites']]) $(id)?.addEventListener('click', () => { if (busy) return; context.reviewMode = mode; void startNewSession(); });
  $('btn-review-topic-selector')?.addEventListener('click', () => $('review-topic-upward-menu').classList.toggle('hidden'));
  bindMenuScrollDismiss($('view-review'), $('review-topic-upward-menu'), $('btn-review-topic-selector'));
  document.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target.closest?.('input,textarea,select,[contenteditable="true"]') ||
      !$('drawer')?.classList.contains('-translate-x-full') || $('profile-dropdown')?.hidden === false || context.deckDialogOpen || $('modal-settings')?.hidden === false ||
      $('view-review')?.classList.contains('hidden') || !$('modal-login')?.classList.contains('hidden') || !$('modal-merge-topics')?.classList.contains('hidden')) return;
    if (event.code === 'Space' || event.key === ' ') {
      if (event.target.closest?.('button,a[href],summary,[role="button"]')) return;
      event.preventDefault(); void revealCard();
    }
    else if (/^[1-4]$/.test(event.key)) { event.preventDefault(); void gradeRecall(Number(event.key) - 1); }
    else if (event.key.toLowerCase() === 'r') { event.preventDefault(); void replayCurrentAudio(); }
  });
  $('reverse-recall-form')?.addEventListener('submit', event => { event.preventDefault(); void submitReverseAnswer(); });
  $('recall-direction')?.addEventListener('change', event => {
    const input = event.target;
    if (input.matches('input[name="recall-direction"]:checked')) void setRecallDirection(input.value);
  });
  document.addEventListener('lexicalspace:interactive', () => renderActiveCard());
  document.addEventListener('click', pronunciation.unlock, { capture: true });
  document.addEventListener('keydown', pronunciation.unlock, { capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pausePracticeAudio();
    else if (session && session.day !== calendarDay()) void startNewSession();
  });
  window.addEventListener('pagehide', pausePracticeAudio);
  $('setting-auto-pronounce')?.addEventListener('change', event => {
    const user = context.currentUser, input = event.target;
    if (!user) return;
    const previous = loadSettings(user);
    try {
      saveSettings(user, { ...previous, autoPronounce: input.checked });
      if (!input.checked) pronunciation.cancel();
    } catch (error) {
      input.checked = previous.autoPronounce;
      notifyFailure(error);
    }
  });
  $('setting-sound-effects')?.addEventListener('change', event => {
    const user = context.currentUser, input = event.target;
    if (!user) return;
    const previous = loadSettings(user);
    try {
      saveSettings(user, { ...previous, soundEffects: input.checked });
      context.SoundManager.loadForUser(user);
    } catch (error) {
      input.checked = previous.soundEffects;
      notifyFailure(error);
    }
  });
  for (const [id, field] of Object.entries(limitFields)) {
    $(id)?.addEventListener('change', event => {
      const user = context.currentUser, input = event.target;
      if (!user) return;
      const previous = loadSettings(user);
      const limit = input.value === '' ? null : input.valueAsNumber;
      if (!input.checkValidity() || (limit !== null && (!Number.isSafeInteger(limit) || limit < 0))) {
        input.value = previous[field] ?? '';
        context.showToast('Enter a whole number from zero, or leave it blank for unlimited.', 'error');
        return;
      }
      try {
        saveSettings(user, { ...previous, [field]: limit });
        void reconcileSession();
      } catch (error) {
        input.value = previous[field] ?? '';
        notifyFailure(error);
      }
    });
  }
}
export function setupSessionEndButtons() {
  $('btn-session-add-words')?.addEventListener('click', () => context.switchView('view-entry'));
  $('btn-session-continue')?.addEventListener('click', () => {
    if (canContinue && !current() && !actionsBlocked()) void startNewSession({ continueLearning: true });
  });
  const checkMore = $('btn-session-restart');
  checkMore?.addEventListener('click', async () => {
    const user = context.currentUser, profile = context.accountGeneration, navigation = context.navigationGeneration;
    if (!user || context.profileLoading || checkMore.disabled) return;
    const isCurrentProfile = () => user === context.currentUser && profile === context.accountGeneration;
    const isCurrentView = () => isCurrentProfile() && navigation === context.navigationGeneration && !$('view-review').classList.contains('hidden');
    checkMore.disabled = true;
    try {
      await context.refreshVocabulary(user);
      if (isCurrentView() && !session) await startNewSession();
    } catch (error) {
      if (isCurrentView()) notifyFailure(error);
    } finally {
      if (isCurrentProfile()) checkMore.disabled = false;
    }
  });
}
