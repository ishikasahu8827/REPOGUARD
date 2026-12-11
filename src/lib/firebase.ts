import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported, logEvent, type Analytics } from 'firebase/analytics';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyCbZm_v41yfT4kRuKncG85YLLKNufQZ-ys',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'repogaurd.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'repogaurd',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'repogaurd.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '237425366358',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:237425366358:web:ca4e7029f40f65672332f7',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-26BEFTZE6Y',
};

export const firebaseApp = initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const googleProvider = new GoogleAuthProvider();
export const db = getFirestore(firebaseApp);

let analyticsInstance: Analytics | null = null;
const analyticsReady: Promise<Analytics | null> =
  typeof window !== 'undefined'
    ? isAnalyticsSupported()
        .then((supported) => {
          if (supported) {
            analyticsInstance = getAnalytics(firebaseApp);
          }
          return analyticsInstance;
        })
        .catch(() => null)
    : Promise.resolve(null);

export async function trackScanEvent(
  eventName: string,
  params?: Record<string, string | number | boolean>,
) {
  try {
    const analytics = analyticsInstance ?? (await analyticsReady);
    if (analytics) {
      logEvent(analytics, eventName, params);
    }
  } catch {
    // Analytics is best-effort and may be blocked by browser privacy extensions
  }
}
