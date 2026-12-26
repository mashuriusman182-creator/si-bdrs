import { getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  signOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const ADMIN_EMAIL = 'bankdarah.rstarakan@gmail.com';
export const AUTH_EMAIL_DOMAIN = 'utdrs.rstarakan.id';
export const FIREBASE_AUTH_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9._-]/g, '');
}

export function usernameToAuthEmail(username: string): string {
  const norm = normalizeUsername(username);
  return `${norm}@${AUTH_EMAIL_DOMAIN}`;
}

export async function provisionStaffAuthAccount(
  username: string,
  pin: string
): Promise<{ uid: string; email: string }> {
  const secondaryName = 'staffProvisioner';
  const secondaryApp =
    getApps().find((item) => item.name === secondaryName) ||
    initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);
  const email = usernameToAuthEmail(username);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, pin);
    return {
      uid: cred.user.uid,
      email: cred.user.email || email,
    };
  } finally {
    await signOut(secondaryAuth).catch(() => undefined);
  }
}

export function extractAuthErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

export function extractFriendlyAuthError(err: unknown): string {
  const code = extractAuthErrorCode(err);
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Username atau PIN tidak sesuai. Periksa kembali atau daftar akun baru.';
    case 'auth/email-already-in-use':
      return 'Username ini sudah terdaftar. Silakan gunakan tab Masuk atau pilih username lain.';
    case 'auth/weak-password':
      return 'PIN minimal 6 angka agar dapat digunakan.';
    case 'auth/invalid-email':
      return 'Format username tidak valid. Gunakan huruf kecil, angka, titik, strip, atau garis bawah.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan masuk gagal. Tunggu beberapa saat lalu coba lagi.';
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return 'Metode login Email/Password belum diaktifkan di Firebase Console. Aktifkan terlebih dahulu agar login User & PIN dapat digunakan.';
    case 'auth/network-request-failed':
      return 'Koneksi internet terputus. Periksa jaringan Anda lalu coba lagi.';
    default:
      return err instanceof Error ? err.message : 'Gagal memproses login. Silakan coba lagi.';
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Koneksi Firebase terputus atau konfigurasi belum sesuai.');
      return false;
    }
    return true;
  }
}
