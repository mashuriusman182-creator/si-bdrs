import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import type {
  BloodBag,
  BloodIssue,
  BloodRequest,
  CancellationSource,
  CancelReturnStatus,
  CrossmatchRecord,
} from '../types/bloodBank';
import { db } from './firebase';
import { clampStr, formatShortDate, generateDocId, generateRefNumber } from './utils';

export function cancellationSourceLabel(src: CancellationSource): string {
  switch (src) {
    case 'crossmatch':
      return 'Crossmatch';
    case 'pengeluaran':
      return 'Pengeluaran (Belum Digunakan)';
    case 'permintaan':
      return 'Permintaan Ruangan';
    case 'stok_terpesan':
      return 'Stok Terpesan';
  }
}

export function cancelReturnStatusMeta(status: CancelReturnStatus): {
  label: string;
  colorClass: string;
} {
  switch (status) {
    case 'tersedia':
      return { label: 'Kembali ke Tersedia', colorClass: 'text-emerald-700 font-medium' };
    case 'karantina':
      return { label: 'Masuk Karantina', colorClass: 'text-amber-700 font-medium' };
    case 'musnah':
      return { label: 'Dimusnahkan', colorClass: 'text-red-700 font-medium' };
    case 'tetap':
      return { label: 'Tanpa Kantong', colorClass: 'text-slate-500' };
  }
}

export interface ExecuteCancellationParams {
  sumberBatal: CancellationSource;
  request?: BloodRequest | null;
  crossmatch?: CrossmatchRecord | null;
  issue?: BloodIssue | null;
  bag?: BloodBag | null;
  allCrossmatches: CrossmatchRecord[];
  allBags: BloodBag[];
  allIssues: BloodIssue[];
  tanggalBatal: string;
  jamBatal: string;
  dibatalkanOleh: string;
  alasanBatal: string;
  statusKembali: CancelReturnStatus;
  catatan: string;
  tanggalLahirPasien?: string;
  nomorFormulir?: string;
  petugasInput: string;
  uid: string;
}

export async function executeBloodCancellation(
  params: ExecuteCancellationParams
): Promise<string> {
  const {
    sumberBatal,
    request,
    crossmatch,
    issue,
    bag,
    allCrossmatches,
    allBags,
    allIssues,
    tanggalBatal,
    jamBatal,
    dibatalkanOleh,
    alasanBatal,
    statusKembali,
    catatan,
    tanggalLahirPasien,
    nomorFormulir,
    petugasInput,
    uid,
  } = params;

  const cancelId = generateDocId('btl');
  const nomorPembatalan = generateRefNumber('BTL');
  const cleanCanceller = clampStr(dibatalkanOleh || petugasInput, 100);
  const cleanReason = clampStr(alasanBatal, 300);
  const cleanNotes = clampStr(catatan, 500);
  const returnLabel =
    statusKembali === 'karantina'
      ? 'karantina'
      : statusKembali === 'musnah'
        ? 'musnah'
        : statusKembali === 'tersedia'
          ? 'stok tersedia'
          : 'tanpa perubahan stok';

  const summaryNote = [
    `Dibatalkan ${formatShortDate(tanggalBatal)} ${jamBatal} oleh ${cleanCanceller}: ${cleanReason}`,
    cleanNotes,
  ]
    .filter(Boolean)
    .join(' — ');

  const batch = writeBatch(db);

  // 1. Audit record in blood_cancellations
  batch.set(doc(db, 'blood_cancellations', cancelId), {
    nomorPembatalan,
    sumberBatal,
    requestId: request?.id || crossmatch?.requestId || issue?.requestId || bag?.reservedRequestId || '',
    nomorPermintaan:
      request?.nomorPermintaan || crossmatch?.nomorPermintaan || issue?.nomorPermintaan || '',
    crossmatchId: crossmatch?.id || issue?.crossmatchId || '',
    issueId: issue?.id || bag?.issuedIssueId || '',
    bagId: bag?.id || crossmatch?.bagId || issue?.bagId || '',
    nomorKantong: bag?.nomorKantong || crossmatch?.nomorKantong || issue?.nomorKantong || '',
    komponen: bag?.komponen || crossmatch?.komponen || issue?.komponen || request?.komponen || '',
    golonganDarah:
      bag?.golonganDarah ||
      crossmatch?.golDonor ||
      issue?.golonganDarah ||
      request?.golonganDarah ||
      '',
    rhesus: bag?.rhesus || crossmatch?.rhDonor || issue?.rhesus || request?.rhesus || '',
    namaPasien:
      request?.namaPasien || crossmatch?.namaPasien || issue?.namaPasien || bag?.reservedPasien || '',
    noRm: request?.noRm || crossmatch?.noRm || issue?.noRm || '',
    tanggalLahirPasien: clampStr(
      tanggalLahirPasien ??
        (request?.tanggalLahirPasien ||
          crossmatch?.tanggalLahirPasien ||
          issue?.tanggalLahirPasien ||
          ''),
      32
    ),
    nomorFormulir: clampStr(
      nomorFormulir ??
        (request?.nomorFormulir || crossmatch?.nomorFormulir || issue?.nomorFormulir || ''),
      64
    ),
    ruangan: request?.ruangan || issue?.ruanganTujuan || '',
    tanggalBatal: clampStr(tanggalBatal, 32),
    jamBatal: clampStr(jamBatal, 16),
    dibatalkanOleh: cleanCanceller,
    alasanBatal: cleanReason,
    statusKembali: bag ? statusKembali : 'tetap',
    petugasInput: clampStr(petugasInput, 100),
    catatan: cleanNotes,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 2. Mark crossmatch as dibatalkan if linked
  if (crossmatch && crossmatch.hasil !== 'dibatalkan') {
    batch.update(doc(db, 'crossmatches', crossmatch.id), {
      hasil: 'dibatalkan',
      verifikator: clampStr(crossmatch.verifikator || petugasInput, 100),
      tanggalBatal: clampStr(tanggalBatal, 32),
      jamBatal: clampStr(jamBatal, 16),
      dibatalkanOleh: cleanCanceller,
      alasanBatal: cleanReason,
      catatan: clampStr(
        `${crossmatch.catatan ? crossmatch.catatan + ' | ' : ''}${summaryNote}. Kantong -> ${returnLabel}.`,
        500
      ),
      updatedAt: serverTimestamp(),
    });
  }

  // 3. Return blood bag back to stock / quarantine / disposal if linked and currently reserved or keluar
  const bagWasIssued = bag?.status === 'keluar';
  if (bag && (bag.status === 'reserved' || bag.status === 'keluar') && statusKembali !== 'tetap') {
    batch.update(doc(db, 'blood_bags', bag.id), {
      status: statusKembali,
      reservedRequestId: '',
      reservedPasien: '',
      issuedIssueId: '',
      lokasiSimpan: statusKembali === 'karantina' ? 'Karantina-01' : bag.lokasiSimpan,
      catatan: clampStr(
        `Dikembalikan ke ${returnLabel} dari pembatalan ${nomorPembatalan}: ${summaryNote}`,
        500
      ),
      updatedAt: serverTimestamp(),
    });
  }

  // 4. Update parent request if applicable
  if (request) {
    if (sumberBatal === 'permintaan') {
      batch.update(doc(db, 'blood_requests', request.id), {
        status: 'batal',
        catatan: clampStr(
          `${request.catatan ? request.catatan + ' | ' : ''}${summaryNote}.`,
          500
        ),
        updatedAt: serverTimestamp(),
      });
    } else if (request.status !== 'batal') {
      const bagMap = new Map(allBags.map((b) => [b.id, b]));
      const nextFulfilled = bagWasIssued
        ? Math.max(0, request.jumlahTerpenuhi - 1)
        : request.jumlahTerpenuhi;

      const otherReservedExists = allCrossmatches.some((other) => {
        if (crossmatch && other.id === crossmatch.id) return false;
        if (bag && other.bagId === bag.id) return false;
        if (other.requestId !== request.id || other.hasil !== 'cocok') return false;
        const otherBag = bagMap.get(other.bagId);
        return otherBag?.status === 'reserved';
      });

      const otherIssuedExists = allIssues.some((iss) => {
        if (bag && iss.bagId === bag.id) return false;
        return iss.requestId === request.id;
      });

      let nextStatus = request.status;
      if (nextFulfilled >= request.jumlahDiminta) {
        nextStatus = 'terdistribusi';
      } else if (otherReservedExists) {
        nextStatus = 'siap_diambil';
      } else if (nextFulfilled > 0 || otherIssuedExists) {
        nextStatus = 'proses_crossmatch';
      } else {
        nextStatus = 'menunggu';
      }

      if (nextFulfilled !== request.jumlahTerpenuhi || nextStatus !== request.status) {
        batch.update(doc(db, 'blood_requests', request.id), {
          jumlahTerpenuhi: nextFulfilled,
          status: nextStatus,
          catatan: clampStr(
            `${request.catatan ? request.catatan + ' | ' : ''}${nomorPembatalan}: ${summaryNote}.`,
            500
          ),
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  await batch.commit();
  return nomorPembatalan;
}
