import { englishStudy, studyLanguage } from './study-language.js';
import { canSyncProfile } from './context.js';
import { createStudySummaryPublisher } from './study-summary.js';
import { updatePracticeMetadata } from './practice-days.js';
import { normalizeRemoteVocabulary, withoutLegacyLevel, compareVersions, timestamp } from './vocabulary.js';
import { nextPendingOperation, readUserWord, acknowledgeOperation, applyRemoteWord, queueExistingFrenchLibrary } from './idb-manager.js';
import { getStudentKey, getLegacyStudentKey } from '../utils/helpers.js';
const flights = new Map();
const wordCollection = englishStudy ? 'words' : 'words_' + studyLanguage;
const statsCollection = englishStudy ? 'metadata' : 'vocabulary_stats_' + studyLanguage;

export const studentStatsId = username => `userWordStats_v3:${getStudentKey(username)}`;
export async function readStudentStats(db, username, get = ref => ref.get()) {
  const collection = db.collection(statsCollection);
  const ref = collection.doc(studentStatsId(username));
  const snapshot = await get(ref);
  if (snapshot.exists) {
    const data = snapshot.data();
    if (data.username !== username) throw new Error('Student metadata ownership mismatch.');
    return { ref, data };
  }
  if (!englishStudy) return { ref, data: {} };
  // A lossy legacy key may belong to a different username. Only migrate an exact owner.
  const legacy = await get(collection.doc(`userWordStats_${getLegacyStudentKey(username)}`));
  const data = legacy.exists ? legacy.data() : null;
  return { ref, data: data?.username === username ? data : {} };
}

// All writes use Firestore transactions: a remote winner is never replaced by an older revision.
export function flushMutationOutbox({ db, username, onStatus = () => {}, onChange = () => {} }) {
  if (!db || !canSyncProfile(username) || !navigator.onLine) return Promise.resolve();
  if (flights.has(username)) return flights.get(username);
  const flight = (async () => {
    let changed = false;
    try {
      await queueExistingFrenchLibrary(username);
      for (;;) {
        const op = await nextPendingOperation(username);
        if (!navigator.onLine) break;
        if (!op) {
          if (changed) { await onChange(username); changed = false; continue; }
          break;
        }
        if (op.username !== username || op.record?.username !== username || op.record.id !== op.wordId) {
          throw new Error('Queued word ownership mismatch.');
        }
        const local = await readUserWord(username, op.wordId);
        const superseded = local && compareVersions(local, op.record) > 0;
        // A later word revision can replace the card update, but its earlier grade still counts.
        if (superseded && !op.practiceAttempt) { await acknowledgeOperation(op); continue; }
        const ref = db.collection(wordCollection).doc(op.wordId);
        const winner = await db.runTransaction(async tx => {
          const snapshot = superseded ? null : await tx.get(ref);
          const remote = snapshot?.exists ? normalizeRemoteVocabulary(snapshot.data(), snapshot.id || op.wordId) : null;
          if (remote && remote.username !== username) throw new Error('Remote word ownership mismatch.');
          const writeWord = !superseded && (!remote || (!op.legacy && compareVersions(remote, op.record) < 0));
          if (!writeWord && !op.practiceAttempt) return remote;
          const { ref: metaRef, data: stats } = await readStudentStats(db, username, doc => tx.get(doc));
          const practice = updatePracticeMetadata(stats, op.practiceAttempt, op.wordId);
          if (!writeWord && !practice) return remote;
          const nextStats = { username, ...practice };
          if (stats.activityLogTimestamp != null) nextStats.activityLogTimestamp = stats.activityLogTimestamp;
          if (stats.wordCount != null) nextStats.wordCount = stats.wordCount;
          let outgoing = remote;
          if (writeWord) {
            const countDelta = Number(!op.record.deleted) - Number(!!remote && !remote.deleted);
            nextStats.wordCount = Math.max(0, (Number(stats.wordCount) || 0) + countDelta);
            // A tombstone carries a revision, preventing delayed writes from resurrecting it.
            outgoing = withoutLegacyLevel(op.record);
            tx.set(ref, outgoing);
          }
          // Replace the bounded data fields as wholes so trimmed day keys are removed.
          tx.set(metaRef, nextStats, practice ? { mergeFields: Object.keys(nextStats) } : { merge: true });
          return outgoing;
        });
        changed = (await acknowledgeOperation(op, winner)) || changed;
      }
      onStatus(true, 'Synced');
    } catch (error) {
      onStatus(false, 'Saved locally · sync pending');
      throw error; // Keep this operation and all later operations queued.
    } finally {
      if (changed) await onChange(username);
    }
  })().finally(() => flights.delete(username));
  flights.set(username, flight);
  return flight;
}
export function createVocabularySync({ db, onChange, onStatus }) {
  let unsubscribe, summary, generation = 0, activeUser = '';
  function stop() {
    generation++;
    unsubscribe?.();
    summary?.stop();
    unsubscribe = summary = null;
    activeUser = '';
  }
  function start(username) {
    if (!db || !canSyncProfile(username)) { stop(); return; }
    if (unsubscribe && activeUser === username) return;
    stop(); activeUser = username;
    let queue = Promise.resolve();
    const ticket = generation;
    const current = () => ticket === generation && activeUser === username;
    const publisher = createStudySummaryPublisher(username, (count, observedAt) => db.runTransaction(async tx => {
      if (!current()) return;
      const { ref, data } = await readStudentStats(db, username, doc => tx.get(doc));
      if (!current() || (!count.owned && !data.username) || timestamp(data.studySummaryAt) > observedAt) return;
      const lastReviewTimestamp = Math.max(timestamp(data.lastReviewTimestamp), count.lastReviewTimestamp);
      if (data.learnedWordCount === count.learnedWordCount && data.reviewedWordCount === count.reviewedWordCount &&
          timestamp(data.lastReviewTimestamp) === lastReviewTimestamp && Number.isSafeInteger(data.wordCount)) return;
      const stats = {
        username, wordCount: Number.isSafeInteger(data.wordCount) ? data.wordCount : count.activeWordCount,
        learnedWordCount: count.learnedWordCount, reviewedWordCount: count.reviewedWordCount,
        lastReviewTimestamp, studySummaryAt: observedAt
      };
      for (const field of ['activityLogTimestamp', 'lastBulkFetchAt']) {
        if (data[field] != null) stats[field] = data[field];
      }
      tx.set(ref, stats, { merge: true });
    }), current);
    summary = publisher;
    unsubscribe = db.collection(wordCollection).where('username', '==', username).onSnapshot({ includeMetadataChanges: true }, snapshot => {
      queue = queue.then(async () => {
        if (!current()) return;
        let changed = false;
        const changes = snapshot.docChanges();
        for (const change of changes) {
          if (!current()) return;
          // Physical removal has no revision. Updated clients delete using tombstones.
          // Never infer a destructive local mutation from a non-authoritative cache view.
          if (change.type === 'removed' || change.doc.metadata?.hasPendingWrites) continue;
          changed = (await applyRemoteWord(normalizeRemoteVocabulary(change.doc.data(), change.doc.id), username)) || changed;
        }
        publisher.observe(snapshot, changes.length > 0);
        if (current() && changed) await onChange(username);
        if (current()) onStatus(!snapshot.metadata.fromCache, snapshot.metadata.fromCache ? 'Offline cache' : 'Connected');
      }).catch(error => { if (current()) { console.warn('Vocabulary reconciliation failed:', error); onStatus(false, 'Sync error'); } });
    }, error => { if (current()) { console.warn('Vocabulary listener failed:', error); onStatus(false, 'Sync error'); } });
  }
  return { start, stop };
}
