import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import type { AnalysisRecord } from '../types/report';

const MAX_CLOUD_SCANS = 25;
const MAX_EXPORT_CHARS = 120_000;

function sanitizeForFirestore(record: AnalysisRecord): Record<string, unknown> {
  const trimmedCli = record.report.exports.cliText.slice(0, MAX_EXPORT_CHARS);
  const trimmedMd = record.report.exports.markdown.slice(0, MAX_EXPORT_CHARS);

  const payload: Record<string, unknown> = {
    id: record.id,
    sourceType: record.sourceType,
    sourceLabel: record.sourceLabel,
    analyzedAt: record.analyzedAt,
    report: {
      ...record.report,
      exports: {
        cliText: trimmedCli,
        markdown: trimmedMd,
      },
    },
  };

  if (record.sourceUrl) {
    payload.sourceUrl = record.sourceUrl;
  }

  return payload;
}

export function subscribeUserScans(
  uid: string,
  onData: (records: AnalysisRecord[]) => void,
  onError: (message: string) => void,
) {
  const scansRef = collection(db, 'users', uid, 'scans');
  const q = query(scansRef, orderBy('analyzedAt', 'desc'), limit(MAX_CLOUD_SCANS));

  return onSnapshot(
    q,
    (snapshot) => {
      const records: AnalysisRecord[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as AnalysisRecord;
        if (data && data.id && data.report) {
          records.push(data);
        }
      });
      onData(records);
    },
    (err) => {
      if (err?.code === 'permission-denied') {
        onError('Firestore rules blocked sync. Deploy firestore.rules in Firebase Console.');
      } else {
        onError('Cloud sync paused — using local history.');
      }
    },
  );
}

export async function saveUserScan(uid: string, record: AnalysisRecord): Promise<void> {
  const scanDoc = doc(db, 'users', uid, 'scans', record.id);
  await setDoc(scanDoc, sanitizeForFirestore(record));
}

export async function deleteUserScan(uid: string, scanId: string): Promise<void> {
  const scanDoc = doc(db, 'users', uid, 'scans', scanId);
  await deleteDoc(scanDoc);
}

export async function clearUserScans(uid: string, scanIds: string[]): Promise<void> {
  if (scanIds.length === 0) return;
  const batch = writeBatch(db);
  for (const id of scanIds) {
    batch.delete(doc(db, 'users', uid, 'scans', id));
  }
  await batch.commit();
}
