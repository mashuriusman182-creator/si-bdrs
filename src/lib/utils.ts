import type {
  AntibodyScreen,
  BagStatus,
  BloodComponent,
  BloodComponentConfig,
  BloodGroup,
  CrossmatchResult,
  RequestStatus,
  RequestUrgency,
  StorageType,
  TempStatus,
} from '../types/bloodBank';
import { BLOOD_COMPONENTS } from '../types/bloodBank';

export function componentLabel(code: BloodComponent | string): string {
  const found = BLOOD_COMPONENTS.find((c) => c.code === code);
  return found ? found.shortLabel : code;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function nowTimeHHMM(): string {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function calcDurationLabel(startHHMM?: string, endHHMM?: string): string | null {
  if (!startHHMM || !endHHMM) return null;
  const s = startHHMM.match(/^(\d{1,2}):(\d{2})$/);
  const e = endHHMM.match(/^(\d{1,2}):(\d{2})$/);
  if (!s || !e) return null;
  let diff = Number(e[1]) * 60 + Number(e[2]) - (Number(s[1]) * 60 + Number(s[2]));
  if (diff < 0) diff += 24 * 60;
  if (diff < 60) return `${diff} menit`;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  return mins > 0 ? `${hrs} jam ${mins} mnt` : `${hrs} jam`;
}

export function refDocId(prefix: string, label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return `${prefix}_${slug || Date.now().toString(36)}`.slice(0, 128);
}

export function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysFromDate(baseDate: string, days: number): string {
  if (!baseDate || baseDate.length < 8) return addDaysIso(days);
  const d = new Date(baseDate.slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return addDaysIso(days);
  d.setDate(d.getDate() + Math.round(days));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getDefaultComponentConfigs(): BloodComponentConfig[] {
  return BLOOD_COMPONENTS.map((c) => {
    const isPlasma = c.code === 'FFP' || c.code === 'CRYO';
    return {
      code: c.code,
      shortLabel: c.shortLabel,
      label: c.label,
      tempRange: c.tempRange,
      defaultVolume: c.defaultVolume,
      shelfLifeDays: c.defaultShelfDays,
      defaultStorage: c.defaultStorage,
      compatA: isPlasma ? ['A', 'AB'] : ['A', 'O'],
      compatB: isPlasma ? ['B', 'AB'] : ['B', 'O'],
      compatAB: isPlasma ? ['AB'] : ['AB', 'A', 'B', 'O'],
      compatO: isPlasma ? ['O', 'A', 'B', 'AB'] : ['O'],
    };
  });
}

export function mergeComponentConfigs(
  stored: BloodComponentConfig[]
): BloodComponentConfig[] {
  const byCode = new Map<BloodComponent, BloodComponentConfig>();
  for (const cfg of stored) {
    byCode.set(cfg.code, cfg);
  }
  return getDefaultComponentConfigs().map((def) => byCode.get(def.code) || def);
}

export function getAllowedDonorGroups(
  config: BloodComponentConfig | undefined,
  golPasien: BloodGroup | string,
  komponen: string
): BloodGroup[] {
  if (config) {
    if (golPasien === 'A') return config.compatA;
    if (golPasien === 'B') return config.compatB;
    if (golPasien === 'AB') return config.compatAB;
    if (golPasien === 'O') return config.compatO;
  }
  const isPlasma = komponen === 'FFP' || komponen === 'CRYO';
  if (isPlasma) {
    if (golPasien === 'A') return ['A', 'AB'];
    if (golPasien === 'B') return ['B', 'AB'];
    if (golPasien === 'AB') return ['AB'];
    if (golPasien === 'O') return ['O', 'A', 'B', 'AB'];
  }
  if (golPasien === 'A') return ['A', 'O'];
  if (golPasien === 'B') return ['B', 'O'];
  if (golPasien === 'AB') return ['AB', 'A', 'B', 'O'];
  return ['O'];
}

export function generateDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function generateRefNumber(prefix: string): string {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const seq = String(Math.floor(100 + Math.random() * 900));
  return `${prefix}/${yy}${mm}${dd}/${seq}`;
}

export function daysUntil(dateStr: string): number {
  if (!dateStr) return 999;
  const target = new Date(dateStr.slice(0, 10) + 'T00:00:00');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatShortDate(dateStr: string): string {
  if (!dateStr) return '-';
  const trimmed = dateStr.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  const dd = String(parsed.getDate()).padStart(2, '0');
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const yyyy = parsed.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateTime(value: string): string {
  if (!value) return '-';
  const trimmed = value.trim();
  const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T\s]+(\d{2}:\d{2})/);
  if (m) {
    return `${m[3]}/${m[2]}/${m[1]} ${m[4]}`;
  }
  return formatShortDate(trimmed);
}

export function clampStr(val: string, max: number): string {
  return val.trim().slice(0, max);
}

export function safeId(val: string): string {
  return val.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

export function normalizeBagNumber(val: string): string {
  return val.trim().replace(/\s+/g, '').toUpperCase();
}

export function bagDocIdFromNumber(nomorKantong: string): string {
  const cleaned = normalizeBagNumber(nomorKantong).replace(/[^A-Z0-9_-]/g, '_');
  return `bag_${cleaned}`.slice(0, 128);
}

export function normalizeRm(val: string): string {
  return val.trim().replace(/\s+/g, '').toUpperCase();
}

export function patientDocIdFromRm(noRm: string): string {
  const cleaned = normalizeRm(noRm).replace(/[^A-Z0-9_-]/g, '_');
  return `pt_${cleaned}`.slice(0, 128);
}

export function calculateAgeFromDob(dob: string): number | null {
  if (!dob || dob.trim().length < 8) return null;
  const trimmed = dob.trim();
  let year: number;
  let month: number;
  let day: number;
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const dmyMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else if (dmyMatch) {
    day = Number(dmyMatch[1]);
    month = Number(dmyMatch[2]);
    year = Number(dmyMatch[3]);
  } else {
    return null;
  }
  const birth = new Date(year, month - 1, day);
  if (
    Number.isNaN(birth.getTime()) ||
    birth.getFullYear() !== year ||
    birth.getMonth() !== month - 1 ||
    birth.getDate() !== day
  ) {
    return null;
  }
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) {
    age -= 1;
  }
  return age >= 0 && age <= 150 ? age : null;
}

export function antibodyScreenMeta(status: AntibodyScreen): {
  label: string;
  colorClass: string;
} {
  switch (status) {
    case 'positif':
      return { label: 'Positif', colorClass: 'text-red-700 font-semibold' };
    case 'negatif':
      return { label: 'Negatif', colorClass: 'text-emerald-700 font-medium' };
    case 'belum':
      return { label: 'Belum Diperiksa', colorClass: 'text-slate-500' };
  }
}

export function exportCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (cell: string | number) => {
    const s = String(cell ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function bagStatusMeta(status: BagStatus): { label: string; colorClass: string } {
  switch (status) {
    case 'tersedia':
      return { label: 'Tersedia', colorClass: 'text-emerald-700' };
    case 'karantina':
      return { label: 'Karantina', colorClass: 'text-amber-700' };
    case 'reserved':
      return { label: 'Terpesan', colorClass: 'text-sky-700' };
    case 'keluar':
      return { label: 'Keluar', colorClass: 'text-slate-600' };
    case 'kedaluwarsa':
      return { label: 'Kedaluwarsa', colorClass: 'text-red-700' };
    case 'musnah':
      return { label: 'Musnah', colorClass: 'text-red-800' };
    case 'retur_pmi':
      return { label: 'Retur PMI', colorClass: 'text-slate-500' };
  }
}

export function requestStatusMeta(status: RequestStatus): { label: string; colorClass: string } {
  switch (status) {
    case 'menunggu':
      return { label: 'Menunggu', colorClass: 'text-amber-700' };
    case 'proses_crossmatch':
      return { label: 'Proses Crossmatch', colorClass: 'text-sky-700' };
    case 'siap_diambil':
      return { label: 'Siap Diambil', colorClass: 'text-emerald-700' };
    case 'terdistribusi':
      return { label: 'Terdistribusi', colorClass: 'text-slate-600' };
    case 'batal':
      return { label: 'Batal', colorClass: 'text-red-700' };
  }
}

export function urgencyMeta(sifat: RequestUrgency): { label: string; colorClass: string } {
  switch (sifat) {
    case 'cito':
      return { label: 'Cito', colorClass: 'text-red-700 font-semibold' };
    case 'urgent':
      return { label: 'Urgent', colorClass: 'text-amber-700 font-medium' };
    case 'rutin':
      return { label: 'Rutin', colorClass: 'text-slate-600' };
  }
}

export function crossmatchResultMeta(hasil: CrossmatchResult): { label: string; colorClass: string } {
  switch (hasil) {
    case 'cocok':
      return { label: 'Cocok', colorClass: 'text-emerald-700 font-semibold' };
    case 'tidak_cocok':
      return { label: 'Tidak Cocok', colorClass: 'text-red-700 font-semibold' };
    case 'konfirmasi':
      return { label: 'Perlu Konfirmasi', colorClass: 'text-amber-700 font-medium' };
    case 'dibatalkan':
      return { label: 'Dibatalkan', colorClass: 'text-slate-500 line-through' };
  }
}

export function storageTypeLabel(t: StorageType): string {
  switch (t) {
    case 'blood_bank_refrigerator':
      return 'Blood Bank Refrigerator';
    case 'freezer_ffp':
      return 'Freezer FFP/Cryo';
    case 'platelet_agitator':
      return 'Platelet Agitator';
    case 'coolbox':
      return 'Coolbox Transport';
  }
}

export function tempStatusFromReading(jenis: StorageType, suhuC: number): TempStatus {
  if (jenis === 'blood_bank_refrigerator' || jenis === 'coolbox') {
    if (suhuC >= 2 && suhuC <= 6) return 'normal';
    if (suhuC >= 1 && suhuC <= 8) return 'peringatan';
    return 'kritis';
  }
  if (jenis === 'platelet_agitator') {
    if (suhuC >= 20 && suhuC <= 24) return 'normal';
    if (suhuC >= 18 && suhuC <= 26) return 'peringatan';
    return 'kritis';
  }
  // freezer_ffp
  if (suhuC <= -18) return 'normal';
  if (suhuC <= -12) return 'peringatan';
  return 'kritis';
}

export function isCompatibleAbo(
  golDonor: string,
  golPasien: string,
  komponen: string,
  config?: BloodComponentConfig
): boolean {
  if (config) {
    const allowed = getAllowedDonorGroups(config, golPasien, komponen);
    return allowed.includes(golDonor as BloodGroup);
  }
  if (komponen === 'FFP' || komponen === 'CRYO') {
    // Plasma compatibility is inverse of red cells
    if (golDonor === 'AB') return true;
    if (golDonor === 'A') return golPasien === 'A' || golPasien === 'O';
    if (golDonor === 'B') return golPasien === 'B' || golPasien === 'O';
    if (golDonor === 'O') return golPasien === 'O';
    return false;
  }
  if (golDonor === 'O') return true;
  if (golDonor === 'A') return golPasien === 'A' || golPasien === 'AB';
  if (golDonor === 'B') return golPasien === 'B' || golPasien === 'AB';
  if (golDonor === 'AB') return golPasien === 'AB';
  return false;
}

export interface GroupMismatchInfo {
  isDifferent: boolean;
  severity: 'ok' | 'warning' | 'critical';
  title: string;
  description: string;
}

export function getBloodGroupMismatchInfo(
  golDonor: string,
  rhDonor: string,
  golPasien: string,
  rhPasien: string,
  komponen: string,
  config?: BloodComponentConfig
): GroupMismatchInfo {
  const aboSame = golDonor === golPasien;
  const rhSame = rhDonor === rhPasien;
  const aboCompat = isCompatibleAbo(golDonor, golPasien, komponen, config);

  if (aboSame && rhSame) {
    return {
      isDifferent: false,
      severity: 'ok',
      title: 'Golongan darah donor dan pasien identik',
      description: `Donor ${golDonor}${rhDonor} sama dengan pasien ${golPasien}${rhPasien}.`,
    };
  }

  if (!aboCompat) {
    return {
      isDifferent: true,
      severity: 'critical',
      title: 'Peringatan Kritis: Golongan ABO tidak cocok / berbeda',
      description: `Donor ${golDonor}${rhDonor} tidak diizinkan masuk ke pasien ${golPasien}${rhPasien} untuk komponen ${komponen} sesuai pengaturan Master Komponen. Berisiko reaksi transfusi hemolitik akut.`,
    };
  }

  if (rhPasien === '-' && rhDonor === '+') {
    return {
      isDifferent: true,
      severity: 'critical',
      title: 'Peringatan Kritis: Rhesus donor (+) dan pasien (-) berbeda',
      description: `Donor ${golDonor}${rhDonor} tidak sama dengan pasien ${golPasien}${rhPasien}. Pasien Rhesus negatif berisiko mengalami sensitisasi anti-D.`,
    };
  }

  return {
    isDifferent: true,
    severity: 'warning',
    title: 'Peringatan: Golongan darah donor dan pasien tidak sama',
    description: `Donor ${golDonor}${rhDonor} berbeda dengan pasien ${golPasien}${rhPasien} (${komponen}), namun diizinkan sesuai matriks kompatibilitas Master Komponen. Harap lakukan verifikasi ganda sebelum transfusi.`,
  };
}

export function extractFriendlyError(err: unknown): string {
  if (err instanceof Error) {
    try {
      const parsed = JSON.parse(err.message);
      if (parsed?.error) {
        if (String(parsed.error).includes('insufficient permissions')) {
          return 'Akses ditolak. Pastikan akun Anda terdaftar sebagai petugas aktif UTDRS.';
        }
        return String(parsed.error);
      }
    } catch {
      return err.message;
    }
  }
  return 'Terjadi kesalahan saat memproses data.';
}
