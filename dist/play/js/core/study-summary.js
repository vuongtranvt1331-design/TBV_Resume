import { normalizeRemoteVocabulary, recallLevelFor, timestamp } from './vocabulary.js';

const WRITE_INTERVAL = 15000;

export function summarizeStudySnapshot(documents, username) {
  let learnedWordCount = 0, reviewedWordCount = 0, lastReviewTimestamp = 0;
  let owned = false, activeWordCount = 0;
  for (const doc of documents) {
    const raw = doc.data();
    if (raw.username !== username || doc.metadata?.hasPendingWrites) continue;
    owned = true;
    const reviewed = timestamp(raw.lastReviewedAt);
    lastReviewTimestamp = Math.max(lastReviewTimestamp, reviewed);
    if (raw.deleted === true) continue;
    activeWordCount++;
    if (Number(raw.reviewCount) > 0 || reviewed > 0) reviewedWordCount++;
    const level = recallLevelFor(normalizeRemoteVocabulary(raw, doc.id));
    if (level === 3 || level === 4) learnedWordCount++;
  }
  return { owned, activeWordCount, learnedWordCount, reviewedWordCount, lastReviewTimestamp };
}

// The word listener already fetched these records for the learner. Publish
// only numbers from its authoritative snapshots, independently of word sync.
export function createStudySummaryPublisher(username, publish, current) {
  let latest, timer, running = false, sent, lastAttempt = 0;

  async function flush() {
    timer = undefined;
    if (!latest || running || !current()) return;
    const { documents, observedAt } = latest;
    latest = undefined;
    const summary = summarizeStudySnapshot(documents, username);
    const hash = JSON.stringify(summary);
    if (hash === sent) return;
    lastAttempt = Date.now();
    running = true;
    try {
      await publish(summary, observedAt);
      sent = hash;
    } catch (error) {
      console.warn('Study summary could not sync:', error?.code || error?.message);
    } finally {
      running = false;
      schedule();
    }
  }

  function schedule() {
    if (latest && !timer && !running && current()) {
      const delay = Math.max(0, lastAttempt + WRITE_INTERVAL - Date.now());
      timer = setTimeout(flush, delay);
    }
  }

  return {
    observe(snapshot, changed) {
      if (!current() || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites ||
          (!changed && (sent || latest))) return;
      const documents = snapshot.docs;
      if (!Array.isArray(documents)) return;
      latest = { documents, observedAt: Date.now() };
      schedule();
    },
    stop() {
      clearTimeout(timer);
      timer = latest = undefined;
    }
  };
}
