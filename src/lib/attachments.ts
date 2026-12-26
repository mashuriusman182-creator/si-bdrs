import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import type {
  AttachmentCategory,
  AttachmentOwnerType,
  LabAttachment,
} from '../types/bloodBank';
import { db, handleFirestoreError, OperationType } from './firebase';
import { clampStr, generateDocId, normalizeRm } from './utils';

const MAX_DATA_URL_LENGTH = 620_000;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SAFE_DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function isSafeImageDataUrl(url: string): boolean {
  return SAFE_DATA_URL_RE.test(url);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('File gambar tidak dapat dibaca. Gunakan format JPG, PNG, atau WebP.'));
    };
    img.src = objectUrl;
  });
}

export async function compressImageToDataUrl(file: File): Promise<{
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
}> {
  if (!ALLOWED_MIME.has(file.type)) {
    throw new Error('Format file harus berupa foto JPG, PNG, atau WebP.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Ukuran file asli terlalu besar (maksimal 15 MB).');
  }

  const img = await loadImageElement(file);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Peramban tidak mendukung kompresi gambar.');
  }

  const mimeType: 'image/jpeg' = 'image/jpeg';
  let maxDim = 1280;
  let quality = 0.78;
  let dataUrl = '';

  for (let attempt = 0; attempt < 8; attempt++) {
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    dataUrl = canvas.toDataURL(mimeType, quality);
    if (dataUrl.length <= MAX_DATA_URL_LENGTH && isSafeImageDataUrl(dataUrl)) {
      break;
    }
    quality = Math.max(0.35, quality - 0.12);
    maxDim = Math.max(640, Math.round(maxDim * 0.8));
  }

  if (!dataUrl || dataUrl.length > MAX_DATA_URL_LENGTH || !isSafeImageDataUrl(dataUrl)) {
    throw new Error('Ukuran foto setelah dikompresi masih terlalu besar. Coba foto dengan resolusi lebih rendah.');
  }

  const baseName = file.name.replace(/\.[^.]+$/, '') || 'foto-lab';
  return {
    fileName: clampStr(`${baseName}.jpg`, 140),
    mimeType,
    sizeBytes: dataUrl.length,
    dataUrl,
  };
}

export async function fetchAttachmentsByOwner(ownerId: string): Promise<LabAttachment[]> {
  try {
    const q = query(
      collection(db, 'lab_attachments'),
      where('ownerId', '==', ownerId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<LabAttachment, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'lab_attachments');
  }
}

export async function fetchAttachmentsByRm(noRm: string): Promise<LabAttachment[]> {
  const normRm = normalizeRm(noRm);
  if (!normRm) return [];
  try {
    const q = query(
      collection(db, 'lab_attachments'),
      where('noRm', '==', normRm),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<LabAttachment, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'lab_attachments');
  }
}

export async function uploadLabAttachment(params: {
  ownerType: AttachmentOwnerType;
  ownerId: string;
  noRm: string;
  namaPasien: string;
  category: AttachmentCategory;
  file: File;
  keterangan: string;
  uploadedBy: string;
  uid: string;
}): Promise<LabAttachment> {
  const compressed = await compressImageToDataUrl(params.file);
  const id = generateDocId('att');
  const payload = {
    ownerType: params.ownerType,
    ownerId: params.ownerId,
    noRm: clampStr(normalizeRm(params.noRm), 40),
    namaPasien: clampStr(params.namaPasien, 120),
    category: params.category,
    fileName: compressed.fileName,
    mimeType: compressed.mimeType,
    sizeBytes: compressed.sizeBytes,
    dataUrl: compressed.dataUrl,
    keterangan: clampStr(params.keterangan, 300),
    uploadedBy: clampStr(params.uploadedBy || 'Petugas UTDRS', 100),
    createdBy: params.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'lab_attachments', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `lab_attachments/${id}`);
  }

  return {
    id,
    ownerType: payload.ownerType,
    ownerId: payload.ownerId,
    noRm: payload.noRm,
    namaPasien: payload.namaPasien,
    category: payload.category,
    fileName: payload.fileName,
    mimeType: payload.mimeType,
    sizeBytes: payload.sizeBytes,
    dataUrl: payload.dataUrl,
    keterangan: payload.keterangan,
    uploadedBy: payload.uploadedBy,
    createdBy: payload.createdBy,
  };
}

export async function deleteLabAttachment(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'lab_attachments', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `lab_attachments/${id}`);
  }
}
