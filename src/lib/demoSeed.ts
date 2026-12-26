import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { addDaysIso, patientDocIdFromRm, todayIsoDate } from './utils';

export async function seedDemoData(uid: string, staffName: string): Promise<void> {
  const today = todayIsoDate();

  // Batch 1: PMI Receipts first so subsequent bag creates pass exists() cleanly
  try {
    const receiptBatch = writeBatch(db);
    const receipt1Id = 'demo-pmi-001';
    const receipt2Id = 'demo-pmi-002';

    receiptBatch.set(doc(db, 'pmi_receipts', receipt1Id), {
      nomorBast: 'BAST-PMI/261222/001',
      asalPmi: 'UTD PMI DKI Jakarta',
      tanggalTerima: today,
      suhuCoolbox: 4.1,
      petugasPengirim: 'Rudi Hartono',
      petugasPenerima: staffName,
      jumlahKantong: 6,
      catatan: 'Pengiriman rutin pagi, segel utuh dan suhu sesuai standar 2–6°C.',
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    receiptBatch.set(doc(db, 'pmi_receipts', receipt2Id), {
      nomorBast: 'BAST-PMI/261222/002',
      asalPmi: 'UTD PMI Kota Tangerang',
      tanggalTerima: addDaysIso(-2),
      suhuCoolbox: 3.8,
      petugasPengirim: 'Dedi Kurniawan',
      petugasPenerima: staffName,
      jumlahKantong: 4,
      catatan: 'Stok tambahan PRC dan FFP untuk kebutuhan akhir pekan.',
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await receiptBatch.commit();

    const bagBatch1 = writeBatch(db);
    const bagBatch2 = writeBatch(db);

    const bags = [
      {
        id: 'demo-bag-001',
        nomorKantong: 'JKT-2612-00141',
        receiptId: receipt1Id,
        asalPmi: 'UTD PMI DKI Jakarta',
        komponen: 'PRC',
        golonganDarah: 'O',
        rhesus: '+',
        volumeMl: 250,
        tanggalAftap: addDaysIso(-5),
        tanggalExpired: addDaysIso(30),
        hasilImltd: 'non_reaktif',
        status: 'tersedia',
        lokasiSimpan: 'BBR-01 (PRC/WB 2–6°C)',
        catatan: 'Kondisi baik, tidak hemolisis.',
      },
      {
        id: 'demo-bag-002',
        nomorKantong: 'JKT-2612-00142',
        receiptId: receipt1Id,
        asalPmi: 'UTD PMI DKI Jakarta',
        komponen: 'PRC',
        golonganDarah: 'A',
        rhesus: '+',
        volumeMl: 245,
        tanggalAftap: addDaysIso(-7),
        tanggalExpired: addDaysIso(28),
        hasilImltd: 'non_reaktif',
        status: 'tersedia',
        lokasiSimpan: 'BBR-01 (PRC/WB 2–6°C)',
        catatan: 'Kondisi baik.',
      },
      {
        id: 'demo-bag-003',
        nomorKantong: 'JKT-2612-00143',
        receiptId: receipt1Id,
        asalPmi: 'UTD PMI DKI Jakarta',
        komponen: 'PRC',
        golonganDarah: 'B',
        rhesus: '+',
        volumeMl: 255,
        tanggalAftap: addDaysIso(-3),
        tanggalExpired: addDaysIso(32),
        hasilImltd: 'non_reaktif',
        status: 'tersedia',
        lokasiSimpan: 'BBR-01 (PRC/WB 2–6°C)',
        catatan: 'Kondisi baik.',
      },
      {
        id: 'demo-bag-004',
        nomorKantong: 'JKT-2612-00144',
        receiptId: receipt1Id,
        asalPmi: 'UTD PMI DKI Jakarta',
        komponen: 'PRC',
        golonganDarah: 'AB',
        rhesus: '+',
        volumeMl: 240,
        tanggalAftap: addDaysIso(-30),
        tanggalExpired: addDaysIso(5),
        hasilImltd: 'non_reaktif',
        status: 'tersedia',
        lokasiSimpan: 'BBR-02 (PRC/WB 2–6°C)',
        catatan: 'Mendekati kedaluwarsa (prioritas FEFO).',
      },
      {
        id: 'demo-bag-005',
        nomorKantong: 'JKT-2612-00145',
        receiptId: receipt1Id,
        asalPmi: 'UTD PMI DKI Jakarta',
        komponen: 'TC',
        golonganDarah: 'O',
        rhesus: '+',
        volumeMl: 60,
        tanggalAftap: addDaysIso(-1),
        tanggalExpired: addDaysIso(4),
        hasilImltd: 'non_reaktif',
        status: 'tersedia',
        lokasiSimpan: 'Agitator-01 (TC 20–24°C)',
        catatan: 'Swirling baik.',
      },
      {
        id: 'demo-bag-006',
        nomorKantong: 'JKT-2612-00146',
        receiptId: receipt1Id,
        asalPmi: 'UTD PMI DKI Jakarta',
        komponen: 'FFP',
        golonganDarah: 'A',
        rhesus: '+',
        volumeMl: 220,
        tanggalAftap: addDaysIso(-10),
        tanggalExpired: addDaysIso(180),
        hasilImltd: 'non_reaktif',
        status: 'tersedia',
        lokasiSimpan: 'Freezer-01 (FFP/Cryo ≤-18°C)',
        catatan: 'Beku sempurna.',
      },
      {
        id: 'demo-bag-007',
        nomorKantong: 'TNG-2612-00821',
        receiptId: receipt2Id,
        asalPmi: 'UTD PMI Kota Tangerang',
        komponen: 'PRC',
        golonganDarah: 'O',
        rhesus: '-',
        volumeMl: 250,
        tanggalAftap: addDaysIso(-4),
        tanggalExpired: addDaysIso(31),
        hasilImltd: 'non_reaktif',
        status: 'tersedia',
        lokasiSimpan: 'BBR-02 (PRC/WB 2–6°C)',
        catatan: 'Stok rhesus negatif.',
      },
      {
        id: 'demo-bag-008',
        nomorKantong: 'TNG-2612-00822',
        receiptId: receipt2Id,
        asalPmi: 'UTD PMI Kota Tangerang',
        komponen: 'WB',
        golonganDarah: 'B',
        rhesus: '+',
        volumeMl: 350,
        tanggalAftap: addDaysIso(-6),
        tanggalExpired: addDaysIso(29),
        hasilImltd: 'non_reaktif',
        status: 'tersedia',
        lokasiSimpan: 'BBR-02 (PRC/WB 2–6°C)',
        catatan: 'Whole blood segar.',
      },
      {
        id: 'demo-bag-009',
        nomorKantong: 'TNG-2612-00823',
        receiptId: receipt2Id,
        asalPmi: 'UTD PMI Kota Tangerang',
        komponen: 'PRC',
        golonganDarah: 'A',
        rhesus: '+',
        volumeMl: 245,
        tanggalAftap: addDaysIso(-2),
        tanggalExpired: addDaysIso(33),
        hasilImltd: 'reaktif',
        status: 'karantina',
        lokasiSimpan: 'Karantina-01',
        catatan: 'Perlu konfirmasi ulang / retur PMI.',
      },
      {
        id: 'demo-bag-010',
        nomorKantong: 'TNG-2612-00824',
        receiptId: receipt2Id,
        asalPmi: 'UTD PMI Kota Tangerang',
        komponen: 'CRYO',
        golonganDarah: 'AB',
        rhesus: '+',
        volumeMl: 40,
        tanggalAftap: addDaysIso(-12),
        tanggalExpired: addDaysIso(150),
        hasilImltd: 'non_reaktif',
        status: 'tersedia',
        lokasiSimpan: 'Freezer-01 (FFP/Cryo ≤-18°C)',
        catatan: 'Penyimpanan beku optimal.',
      },
    ];

    bags.forEach((bag, idx) => {
      const targetBatch = idx < 5 ? bagBatch1 : bagBatch2;
      targetBatch.set(doc(db, 'blood_bags', bag.id), {
        nomorKantong: bag.nomorKantong,
        receiptId: bag.receiptId,
        asalPmi: bag.asalPmi,
        komponen: bag.komponen,
        golonganDarah: bag.golonganDarah,
        rhesus: bag.rhesus,
        volumeMl: bag.volumeMl,
        tanggalAftap: bag.tanggalAftap,
        tanggalExpired: bag.tanggalExpired,
        hasilImltd: bag.hasilImltd,
        status: bag.status,
        lokasiSimpan: bag.lokasiSimpan,
        reservedRequestId: '',
        reservedPasien: '',
        issuedIssueId: '',
        catatan: bag.catatan,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await bagBatch1.commit();
    await bagBatch2.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'pmi_receipts/blood_bags');
  }

  // Batch 2: Blood Requests + Cold Storage Logs
  try {
    const batch2 = writeBatch(db);
    const requests = [
      {
        id: 'demo-req-001',
        nomorPermintaan: 'REQ/261222/101',
        ruangan: 'IGD',
        dokterPeminta: 'dr. Hendra Wijaya, Sp.EM',
        namaPasien: 'Budi Santoso',
        noRm: 'RM-2409812',
        jenisKelamin: 'L',
        umurTahun: 54,
        diagnosis: 'Anemia berat ec perdarahan saluran cerna atas',
        kadarHb: 5.8,
        golonganDarah: 'O',
        rhesus: '+',
        komponen: 'PRC',
        jumlahDiminta: 2,
        sifat: 'cito',
        tanggalPermintaan: today,
        catatan: 'Pasien rencana transfusi segera di ruang resusitasi.',
      },
      {
        id: 'demo-req-002',
        nomorPermintaan: 'REQ/261222/102',
        ruangan: 'OK (Kamar Operasi)',
        dokterPeminta: 'dr. Siti Rahma, Sp.B',
        namaPasien: 'Dewi Lestari',
        noRm: 'RM-2410345',
        jenisKelamin: 'P',
        umurTahun: 38,
        diagnosis: 'Persiapan laparotomi elektif',
        kadarHb: 9.2,
        golonganDarah: 'A',
        rhesus: '+',
        komponen: 'PRC',
        jumlahDiminta: 1,
        sifat: 'urgent',
        tanggalPermintaan: today,
        catatan: 'Mohon disiapkan untuk jadwal operasi pukul 14.00.',
      },
      {
        id: 'demo-req-003',
        nomorPermintaan: 'REQ/261222/103',
        ruangan: 'ICU',
        dokterPeminta: 'dr. Agus Pratama, Sp.An',
        namaPasien: 'Ahmad Fauzi',
        noRm: 'RM-2408771',
        jenisKelamin: 'L',
        umurTahun: 62,
        diagnosis: 'Trombositopenia sepsis berat',
        kadarHb: 10.4,
        golonganDarah: 'O',
        rhesus: '+',
        komponen: 'TC',
        jumlahDiminta: 2,
        sifat: 'rutin',
        tanggalPermintaan: today,
        catatan: 'Pantau jumlah trombosit pasca transfusi.',
      },
    ];

    for (const { id, ...requestData } of requests) {
      batch2.set(doc(db, 'blood_requests', id), {
        ...requestData,
        jumlahTerpenuhi: 0,
        status: 'menunggu',
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const tempLogs = [
      {
        id: 'demo-log-001',
        namaAlat: 'BBR-01',
        jenisAlat: 'blood_bank_refrigerator',
        suhuC: 3.9,
        statusSuhu: 'normal',
        shift: 'pagi',
        petugas: staffName,
        waktuCatat: `${today} 07:00`,
        catatan: 'Stabil, alarm aktif.',
      },
      {
        id: 'demo-log-002',
        namaAlat: 'Freezer-01',
        jenisAlat: 'freezer_ffp',
        suhuC: -24.5,
        statusSuhu: 'normal',
        shift: 'pagi',
        petugas: staffName,
        waktuCatat: `${today} 07:05`,
        catatan: 'Pintu rapat, bunga es minimal.',
      },
      {
        id: 'demo-log-003',
        namaAlat: 'Agitator-01',
        jenisAlat: 'platelet_agitator',
        suhuC: 22.0,
        statusSuhu: 'normal',
        shift: 'pagi',
        petugas: staffName,
        waktuCatat: `${today} 07:10`,
        catatan: 'Gerakan agitasi normal 60 rpm.',
      },
    ];

    for (const { id, ...logData } of tempLogs) {
      batch2.set(doc(db, 'cold_storage_logs', id), {
        ...logData,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch2.commit();

    const patientBatch = writeBatch(db);
    const demoPatients = [
      {
        noRm: 'RM-2409812',
        namaPasien: 'Budi Santoso',
        tanggalLahir: '1972-04-18',
        jenisKelamin: 'L',
        golonganDarah: 'O',
        rhesus: '+',
        hasilScreeningAntibodi: 'negatif',
        catatanScreening: 'Skrining antibodi negatif.',
        catatanKlinis: 'Perdarahan saluran cerna atas.',
      },
      {
        noRm: 'RM-2410345',
        namaPasien: 'Dewi Lestari',
        tanggalLahir: '1988-09-12',
        jenisKelamin: 'P',
        golonganDarah: 'A',
        rhesus: '+',
        hasilScreeningAntibodi: 'belum',
        catatanScreening: '',
        catatanKlinis: 'Persiapan laparotomi elektif.',
      },
      {
        noRm: 'RM-2408771',
        namaPasien: 'Ahmad Fauzi',
        tanggalLahir: '1964-01-25',
        jenisKelamin: 'L',
        golonganDarah: 'O',
        rhesus: '+',
        hasilScreeningAntibodi: 'negatif',
        catatanScreening: 'Skrining antibodi negatif.',
        catatanKlinis: 'Trombositopenia sepsis berat.',
      },
    ];
    for (const pt of demoPatients) {
      patientBatch.set(doc(db, 'patients', patientDocIdFromRm(pt.noRm)), {
        ...pt,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await patientBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'blood_requests/cold_storage_logs');
  }
}
