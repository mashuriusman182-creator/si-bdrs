import { Timestamp } from 'firebase/firestore';

export type BloodComponent =
  | 'PRC'
  | 'PRC_LEUKO'
  | 'PCLR'
  | 'WB'
  | 'TC'
  | 'TC_APHERESIS'
  | 'TC_POOL'
  | 'FFP'
  | 'CRYO'
  | 'WE';
export type BloodGroup = 'A' | 'B' | 'AB' | 'O';
export type Rhesus = '+' | '-';
export type ImltdResult = 'non_reaktif' | 'reaktif';
export type BagStatus =
  | 'tersedia'
  | 'karantina'
  | 'reserved'
  | 'keluar'
  | 'kedaluwarsa'
  | 'musnah'
  | 'retur_pmi';

export type RequestUrgency = 'cito' | 'urgent' | 'rutin';
export type RequestStatus =
  | 'menunggu'
  | 'proses_crossmatch'
  | 'siap_diambil'
  | 'terdistribusi'
  | 'batal';

export type JaminanType = 'Umum' | 'BPJS' | 'ASURANSI' | 'JAMKESDA' | 'JASARAHARJA';
export const JAMINAN_OPTIONS: JaminanType[] = [
  'Umum',
  'BPJS',
  'ASURANSI',
  'JAMKESDA',
  'JASARAHARJA',
];

export type BloodRequestType = 'permintaan_darah' | 'coombs_tes';
export const BLOOD_REQUEST_TYPE_OPTIONS: { value: BloodRequestType; label: string }[] = [
  { value: 'permintaan_darah', label: 'Permintaan darah' },
  { value: 'coombs_tes', label: "Coomb's Tes" },
];
export const BLOOD_REQUEST_TYPE_LABELS: Record<BloodRequestType, string> = {
  permintaan_darah: 'Permintaan darah',
  coombs_tes: "Coomb's Tes",
};

export type Agglutination = '-' | '+1' | '+2' | '+3' | '+4';
export type CrossmatchMethod = 'gel_test' | 'tube_test';
export type CrossmatchResult = 'cocok' | 'tidak_cocok' | 'konfirmasi' | 'dibatalkan';
export type AntibodyScreen = 'negatif' | 'positif' | 'belum';

export type StorageType =
  | 'blood_bank_refrigerator'
  | 'freezer_ffp'
  | 'platelet_agitator'
  | 'coolbox';
export type TempStatus = 'normal' | 'peringatan' | 'kritis';
export type ShiftType = 'pagi' | 'sore' | 'malam';
export type StaffRole = 'super_admin' | 'petugas' | 'admin' | 'analis' | 'viewer';

export function isSuperAdminRole(role?: StaffRole | null): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function staffRoleLabel(role?: StaffRole | null): string {
  if (role === 'super_admin' || role === 'admin') return 'Super Admin';
  if (role === 'petugas') return 'Petugas';
  if (role === 'analis') return 'Analis';
  return 'Viewer';
}

export interface StaffProfile {
  uid: string;
  displayName: string;
  username?: string;
  email: string;
  role: StaffRole;
  unit: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PmiReceipt {
  id: string;
  nomorBast: string;
  asalPmi: string;
  tanggalTerima: string;
  shift?: ShiftType;
  kodePermintaanPmi?: string;
  suhuCoolbox: number;
  petugasPengirim: string;
  petugasPenerima: string;
  jumlahKantong: number;
  status?: 'aktif' | 'dibatalkan';
  catatan: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BloodBag {
  id: string;
  nomorKantong: string;
  receiptId: string;
  asalPmi: string;
  komponen: BloodComponent;
  golonganDarah: BloodGroup;
  rhesus: Rhesus;
  volumeMl: number;
  tanggalAftap: string;
  tanggalExpired: string;
  hasilImltd: ImltdResult;
  status: BagStatus;
  lokasiSimpan: string;
  reservedRequestId: string;
  reservedPasien: string;
  issuedIssueId: string;
  catatan: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BloodRequest {
  id: string;
  nomorPermintaan: string;
  ruangan: string;
  dokterPeminta: string;
  namaPasien: string;
  noRm: string;
  jenisKelamin: 'L' | 'P';
  tanggalLahirPasien?: string;
  nomorFormulir?: string;
  jaminan?: JaminanType;
  jenisPermintaan?: BloodRequestType;
  umurTahun: number;
  diagnosis: string;
  kadarHb: number;
  golonganDarah: BloodGroup | 'BELUM';
  rhesus: Rhesus | 'BELUM';
  komponen: BloodComponent;
  jumlahDiminta: number;
  jumlahTerpenuhi: number;
  sifat: RequestUrgency;
  status: RequestStatus;
  tanggalPermintaan: string;
  jamPermintaan?: string;
  catatan: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CrossmatchRecord {
  id: string;
  nomorCrossmatch: string;
  requestId: string;
  nomorPermintaan: string;
  namaPasien: string;
  noRm: string;
  tanggalLahirPasien?: string;
  nomorFormulir?: string;
  bagId: string;
  nomorKantong: string;
  komponen: BloodComponent;
  golPasien: BloodGroup;
  rhPasien: Rhesus;
  golDonor: BloodGroup;
  rhDonor: Rhesus;
  metode: CrossmatchMethod;
  skriningAntibodi: AntibodyScreen;
  mayor: Agglutination;
  minor: Agglutination;
  autokontrol: Agglutination;
  dctIat: Agglutination;
  hasil: CrossmatchResult;
  pemeriksa: string;
  verifikator: string;
  tanggalUji: string;
  jamMulaiCross?: string;
  jamSelesaiCross?: string;
  tanggalBatal?: string;
  jamBatal?: string;
  dibatalkanOleh?: string;
  alasanBatal?: string;
  catatan: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BloodIssue {
  id: string;
  nomorPengeluaran: string;
  requestId: string;
  nomorPermintaan: string;
  crossmatchId: string;
  bagId: string;
  nomorKantong: string;
  komponen: BloodComponent;
  golonganDarah: BloodGroup;
  rhesus: Rhesus;
  namaPasien: string;
  noRm: string;
  tanggalLahirPasien?: string;
  nomorFormulir?: string;
  ruanganTujuan: string;
  pengambil: string;
  suhuTransport: number;
  kondisiVisual: 'baik' | 'tidak_layak';
  petugasPengeluaran: string;
  tanggalKeluar: string;
  jamKeluar?: string;
  catatan: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ColdStorageLog {
  id: string;
  namaAlat: string;
  jenisAlat: StorageType;
  suhuC: number;
  statusSuhu: TempStatus;
  shift: ShiftType;
  petugas: string;
  waktuCatat: string;
  catatan: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PatientRecord {
  id: string;
  noRm: string;
  namaPasien: string;
  tanggalLahir: string;
  jenisKelamin: 'L' | 'P';
  golonganDarah: BloodGroup | 'BELUM';
  rhesus: Rhesus | 'BELUM';
  hasilScreeningAntibodi: AntibodyScreen;
  catatanScreening: string;
  catatanKlinis: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BloodComponentConfig {
  code: BloodComponent;
  shortLabel: string;
  label: string;
  tempRange: string;
  defaultVolume: number;
  shelfLifeDays: number;
  defaultStorage: string;
  compatA: BloodGroup[];
  compatB: BloodGroup[];
  compatAB: BloodGroup[];
  compatO: BloodGroup[];
  updatedBy?: string;
  updatedAt?: Timestamp;
}

export interface WardRecord {
  id: string;
  nama: string;
  kode: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DoctorRecord {
  id: string;
  nama: string;
  spesialis: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type CancellationSource = 'crossmatch' | 'pengeluaran' | 'permintaan' | 'stok_terpesan';
export type CancelReturnStatus = 'tersedia' | 'karantina' | 'musnah' | 'tetap';

export interface BloodCancellation {
  id: string;
  nomorPembatalan: string;
  sumberBatal: CancellationSource;
  requestId: string;
  nomorPermintaan: string;
  crossmatchId: string;
  issueId: string;
  bagId: string;
  nomorKantong: string;
  komponen: BloodComponent | '';
  golonganDarah: BloodGroup | 'BELUM' | '';
  rhesus: Rhesus | 'BELUM' | '';
  namaPasien: string;
  noRm: string;
  tanggalLahirPasien?: string;
  nomorFormulir?: string;
  ruangan: string;
  tanggalBatal: string;
  jamBatal: string;
  dibatalkanOleh: string;
  alasanBatal: string;
  statusKembali: CancelReturnStatus;
  petugasInput: string;
  catatan: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export const CANCEL_REASONS = [
  'Pasien batal operasi / tindakan',
  'Kondisi pasien membaik (tidak jadi transfusi)',
  'Darah tidak jadi digunakan di ruangan',
  'Permintaan diganti / dibatalkan dokter',
  'Pasien pindah / dirujuk ke RS lain',
  'Pasien meninggal dunia',
  'Kesalahan pemilihan kantong / salah input',
  'Alasan lain',
];

export const BLOOD_COMPONENTS: {
  code: BloodComponent;
  shortLabel: string;
  label: string;
  tempRange: string;
  defaultVolume: number;
  defaultShelfDays: number;
  defaultStorage: string;
}[] = [
  {
    code: 'PRC',
    shortLabel: 'PRC',
    label: 'Packed Red Cells',
    tempRange: '2–6°C',
    defaultVolume: 250,
    defaultShelfDays: 21,
    defaultStorage: 'BBR-01 (PRC/WB 2–6°C)',
  },
  {
    code: 'PRC_LEUKO',
    shortLabel: 'PRC Leuko',
    label: 'PRC Leukodepleted',
    tempRange: '2–6°C',
    defaultVolume: 250,
    defaultShelfDays: 21,
    defaultStorage: 'BBR-01 (PRC/WB 2–6°C)',
  },
  {
    code: 'PCLR',
    shortLabel: 'PCLR',
    label: 'Packed Cells Leukoreduced',
    tempRange: '2–6°C',
    defaultVolume: 250,
    defaultShelfDays: 21,
    defaultStorage: 'BBR-01 (PRC/WB 2–6°C)',
  },
  {
    code: 'WB',
    shortLabel: 'WB',
    label: 'Whole Blood',
    tempRange: '2–6°C',
    defaultVolume: 350,
    defaultShelfDays: 35,
    defaultStorage: 'BBR-02 (PRC/WB 2–6°C)',
  },
  {
    code: 'TC',
    shortLabel: 'TC',
    label: 'Thrombocyte Concentrate',
    tempRange: '20–24°C',
    defaultVolume: 60,
    defaultShelfDays: 5,
    defaultStorage: 'Agitator-01 (TC 20–24°C)',
  },
  {
    code: 'TC_APHERESIS',
    shortLabel: 'TC Aph.',
    label: 'TC Apheresis',
    tempRange: '20–24°C',
    defaultVolume: 220,
    defaultShelfDays: 5,
    defaultStorage: 'Agitator-01 (TC 20–24°C)',
  },
  {
    code: 'TC_POOL',
    shortLabel: 'TC Pool',
    label: 'TC Pool',
    tempRange: '20–24°C',
    defaultVolume: 250,
    defaultShelfDays: 5,
    defaultStorage: 'Agitator-01 (TC 20–24°C)',
  },
  {
    code: 'FFP',
    shortLabel: 'FFP',
    label: 'Fresh Frozen Plasma',
    tempRange: '≤ -18°C',
    defaultVolume: 220,
    defaultShelfDays: 365,
    defaultStorage: 'Freezer-01 (FFP/Cryo ≤-18°C)',
  },
  {
    code: 'CRYO',
    shortLabel: 'Cryo',
    label: 'Cryoprecipitate',
    tempRange: '≤ -18°C',
    defaultVolume: 40,
    defaultShelfDays: 365,
    defaultStorage: 'Freezer-01 (FFP/Cryo ≤-18°C)',
  },
  {
    code: 'WE',
    shortLabel: 'WE',
    label: 'Washed Erythrocyte',
    tempRange: '2–6°C',
    defaultVolume: 200,
    defaultShelfDays: 1,
    defaultStorage: 'BBR-02 (PRC/WB 2–6°C)',
  },
];

export const BLOOD_GROUPS: BloodGroup[] = ['A', 'B', 'AB', 'O'];
export const RHESUS_OPTIONS: Rhesus[] = ['+', '-'];
export const AGGLUTINATION_OPTIONS: Agglutination[] = ['-', '+1', '+2', '+3', '+4'];

export const HOSPITAL_WARDS = [
  'IGD',
  'ICU',
  'HCU',
  'NICU',
  'PICU',
  'OK (Kamar Operasi)',
  'VK (Kebidanan)',
  'Hemodialisa',
  'Rawat Inap Lt. 3 (Bedah)',
  'Rawat Inap Lt. 4 (Penyakit Dalam)',
  'Rawat Inap Lt. 5 (Anak)',
  'Rawat Inap VIP',
];

export const PMI_SOURCES = [
  'UTD PMI DKI Jakarta',
  'UTD PMI Pusat',
  'UTD PMI Kota Tangerang',
  'UTD PMI Kota Bekasi',
  'UTD PMI Kota Depok',
  'UTD PMI Kota Bogor',
];

export const STORAGE_LOCATIONS = [
  'BBR-01 (PRC/WB 2–6°C)',
  'BBR-02 (PRC/WB 2–6°C)',
  'BBR-03 (Reserved 2–6°C)',
  'Agitator-01 (TC 20–24°C)',
  'Freezer-01 (FFP/Cryo ≤-18°C)',
  'Karantina-01',
];

export type ReferralType =
  | 'incompatible'
  | 'screening_positif'
  | 'identifikasi_antibodi'
  | 'coombs_test'
  | 'golongan_sulit'
  | 'lainnya';
export type ReferralStatus = 'dikirim' | 'proses_pmi' | 'selesai' | 'dibatalkan';

export interface PmiReferral {
  id: string;
  nomorRujukan: string;
  tanggalRujukan: string;
  jamRujukan: string;
  tujuanPmi: string;
  noRm: string;
  namaPasien: string;
  golonganDarah: BloodGroup | 'BELUM';
  rhesus: Rhesus | 'BELUM';
  crossmatchId: string;
  nomorKantong: string;
  jenisPemeriksaan: ReferralType;
  hasilRujukan: string;
  status: ReferralStatus;
  tanggalHasil: string;
  petugasPengirim: string;
  catatan: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ReactionType =
  | 'alergi'
  | 'febril'
  | 'hemolitik_akut'
  | 'hemolitik_lambat'
  | 'trali'
  | 'taco'
  | 'anafilaksis'
  | 'lainnya';
export type ReactionSeverity = 'ringan' | 'sedang' | 'berat';
export type ReactionStatus = 'dilaporkan' | 'investigasi' | 'selesai';

export interface TransfusionReaction {
  id: string;
  nomorLaporan: string;
  tanggalKejadian: string;
  jamKejadian: string;
  noRm: string;
  namaPasien: string;
  tanggalLahirPasien?: string;
  nomorFormulir?: string;
  ruangan: string;
  nomorKantong: string;
  komponen: BloodComponent | '';
  golonganDarah: BloodGroup | 'BELUM' | '';
  rhesus: Rhesus | 'BELUM' | '';
  jenisReaksi: ReactionType;
  derajat: ReactionSeverity;
  gejala: string;
  tindakanAwal: string;
  statusInvestigasi: ReactionStatus;
  hasilInvestigasi: string;
  pelapor: string;
  catatan: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ReagentKind = 'sel_panel' | 'tsell_abo' | 'keduanya';
export type ReagentRequestStatus = 'diajukan' | 'diproses' | 'diterima' | 'dibatalkan';

export interface ReagentRequest {
  id: string;
  nomorPermintaan: string;
  tanggalPermintaan: string;
  jamPermintaan: string;
  jenisReagensia: ReagentKind;
  jumlahSelPanel: number;
  jumlahTsellAbo: number;
  satuan: string;
  tujuanPmi: string;
  peminta: string;
  sifat: RequestUrgency;
  status: ReagentRequestStatus;
  tanggalTerima: string;
  lotReagensia: string;
  catatan: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AttachmentOwnerType = 'crossmatch' | 'patient';
export type AttachmentCategory =
  | 'foto_cross'
  | 'foto_golongan'
  | 'foto_screening'
  | 'hasil_incompatible'
  | 'hasil_coombs';

export interface LabAttachment {
  id: string;
  ownerType: AttachmentOwnerType;
  ownerId: string;
  noRm: string;
  namaPasien: string;
  category: AttachmentCategory;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  keterangan: string;
  uploadedBy: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export const REFERRAL_TYPE_LABELS: Record<ReferralType, string> = {
  incompatible: 'Incompatible Crossmatch',
  screening_positif: 'Screening Antibodi Positif',
  identifikasi_antibodi: 'Identifikasi Antibodi',
  coombs_test: 'Pemeriksaan Coombs Test (DCT/IAT)',
  golongan_sulit: 'Diskrepansi / Golongan Darah Sulit',
  lainnya: 'Pemeriksaan Rujukan Lainnya',
};

export const REACTION_TYPE_LABELS: Record<ReactionType, string> = {
  alergi: 'Alergi / Urtikaria',
  febril: 'Febril Non-Hemolitik (FNHTR)',
  hemolitik_akut: 'Hemolitik Akut',
  hemolitik_lambat: 'Hemolitik Lambat',
  trali: 'TRALI (Cedera Paru Akut)',
  taco: 'TACO (Kelebihan Beban Sirkulasi)',
  anafilaksis: 'Anafilaksis',
  lainnya: 'Reaksi Lainnya',
};

export const ATTACHMENT_CATEGORY_LABELS: Record<AttachmentCategory, string> = {
  foto_cross: 'Foto Hasil Crossmatch',
  foto_golongan: 'Foto Golongan Darah',
  foto_screening: 'Foto Screening Antibodi',
  hasil_incompatible: 'Hasil Incompatible',
  hasil_coombs: 'Hasil Coombs Test (DCT/IAT)',
};

export type ActiveTab =
  | 'ringkasan'
  | 'stok'
  | 'input_data'
  | 'permintaan'
  | 'crossmatch'
  | 'pengeluaran'
  | 'pembatalan'
  | 'suhu'
  | 'laporan'
  | 'reagensia'
  | 'admin';
