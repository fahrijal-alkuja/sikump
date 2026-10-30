// server/api/kepegawaian/sister/sync.post.ts
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma } from '~~/server/utils/prisma'
import { requireAdmin } from '~~/server/utils/auth'
import { sisterService } from '~~/server/utils/sister'

const toText = (val: any, fallback = '-'): string => {
  if (val === null || val === undefined) return fallback
  if (Array.isArray(val)) return val.length > 0 ? val.join(', ') : fallback
  const str = String(val).trim()
  return str.length > 0 ? str : fallback
}

export default defineEventHandler(async (event) => {
  const session = requireAdmin(event)
  const body = await readBody<{
    nik: string
    idSdm?: string
  }>(event)

  const nik = String(body.nik || '').trim()
  if (!nik) {
    throw createError({ statusCode: 400, message: 'Parameter NIK diperlukan' })
  }

  const dosen = await prisma.tmst_dosen.findUnique({
    where: { nik }
  })

  if (!dosen) {
    throw createError({ statusCode: 404, message: 'Data dosen lokal tidak ditemukan' })
  }

  // 1. Resolve SDM Item di SISTER
  let sdmItem = null
  if (body.idSdm || (dosen.id_sdm_sister && dosen.id_sdm_sister.includes('-'))) {
    const allSdm = await sisterService.getDaftarSdm()
    const targetId = body.idSdm || dosen.id_sdm_sister
    sdmItem = allSdm.find((s) => s.id_sdm === targetId) || null
  }

  if (!sdmItem) {
    sdmItem = await sisterService.resolveIdSdm(dosen.nidn || dosen.nuptk || '', dosen.nama_dosen)
  }

  if (!sdmItem) {
    throw createError({
      statusCode: 404,
      message: `Dosen '${dosen.nama_dosen}' (NIDN: ${dosen.nidn || '-'}) tidak ditemukan pada daftar SDM resmi SISTER Kemdiktisaintek.`
    })
  }

  const idSdm = sdmItem.id_sdm

  // 2. Tarik Data Portofolio & Profil Lengkap dari SISTER
  const [
    pendidikanList,
    jafungList,
    pangkatList,
    sertifikasiList,
    penelitianList,
    pengabdianList,
    publikasiList,
    penugasanList,
    profilPribadi,
    kependudukan,
    alamatPribadi,
    keluargaPribadi,
    bkdReportList
  ] = await Promise.all([
    sisterService.getPendidikan(idSdm).catch(() => []),
    sisterService.getJabatanFungsional(idSdm).catch(() => []),
    sisterService.getKepangkatan(idSdm).catch(() => []),
    sisterService.getSertifikasi(idSdm).catch(() => []),
    sisterService.getPenelitian(idSdm).catch(() => []),
    sisterService.getPengabdian(idSdm).catch(() => []),
    sisterService.getPublikasi(idSdm).catch(() => []),
    sisterService.getPenugasan(idSdm).catch(() => []),
    sisterService.getDataPribadiProfil(idSdm).catch(() => null),
    sisterService.getDataPribadiKependudukan(idSdm).catch(() => null),
    sisterService.getDataPribadiAlamat(idSdm).catch(() => null),
    sisterService.getDataPribadiKeluarga(idSdm).catch(() => null),
    sisterService.getLaporanBkd(idSdm).catch(() => [])
  ])

  // Hitung kualifikasi tertinggi
  let highestJenjangKode: number | null = null
  for (const p of pendidikanList) {
    const k = sisterService.mapJenjangToKode(p.jenjang_pendidikan || '')
    if (!highestJenjangKode || k > highestJenjangKode) {
      highestJenjangKode = k
    }
  }

  let highestJafungId: string | null = null
  for (const j of jafungList) {
    const jId = sisterService.mapJafungToLocalId(j.jabatan_fungsional || '')
    if (!highestJafungId || Number(jId) > Number(highestJafungId)) {
      highestJafungId = jId
    }
  }

  const latestSert = sertifikasiList[0] || null

  // 3. Update Database Lokal (Perbarui jika berbeda dengan SISTER)
  await prisma.$transaction(async (tx) => {
    // 3.1 Update Identitas Dosen
    const updatePayload: any = {
      id_sdm_sister: idSdm,
      last_synced_sister: new Date(),
      sister_sync_status: 'synced'
    }

    if (sdmItem.nama_sdm) updatePayload.nama_dosen = sdmItem.nama_sdm.slice(0, 100)
    if (sdmItem.nidn) updatePayload.nidn = sdmItem.nidn.slice(0, 50)
    if (sdmItem.nuptk) updatePayload.nuptk = sdmItem.nuptk.slice(0, 50)
    if (sdmItem.nama_status_aktif) {
      updatePayload.status_aktif = sdmItem.nama_status_aktif.trim().toLowerCase() === 'aktif' ? '1' : '0'
    }

    // Lengkapi profil biodata dari Data Pribadi SISTER jika tersedia
    if (profilPribadi?.jenis_kelamin) {
      updatePayload.jenis_kelamin = profilPribadi.jenis_kelamin.toUpperCase().startsWith('P') ? 'P' : 'L'
    }
    if (profilPribadi?.tempat_lahir) {
      updatePayload.tempat_lahir = profilPribadi.tempat_lahir.slice(0, 100)
    }
    if (profilPribadi?.tanggal_lahir) {
      updatePayload.tanggal_lahir = new Date(profilPribadi.tanggal_lahir)
    }

    if (kependudukan?.nik) {
      updatePayload.nomor_ktp = kependudukan.nik.slice(0, 50)
    }
    if (kependudukan?.agama) {
      updatePayload.agama = kependudukan.agama.slice(0, 50)
    }

    if (alamatPribadi?.alamat) {
      const fullAlamat = [
        alamatPribadi.alamat,
        alamatPribadi.kelurahan ? `Kel. ${alamatPribadi.kelurahan}` : '',
        alamatPribadi.kota_kabupaten || ''
      ].filter(Boolean).join(', ')
      updatePayload.alamat = fullAlamat.slice(0, 255)
    }
    if (alamatPribadi?.telepon_hp) {
      updatePayload.telepon = alamatPribadi.telepon_hp.slice(0, 50)
    }

    if (highestJenjangKode) {
      updatePayload.kode_jenjang_pendidikan = highestJenjangKode
    }
    if (highestJafungId) {
      updatePayload.kode_jabatan_akademik = highestJafungId
    }
    if (latestSert) {
      const serdosVal = latestSert.nomor_registrasi || latestSert.sk_sertifikasi
      if (serdosVal) {
        updatePayload.no_sertifikasi_dosen = String(serdosVal).trim().slice(0, 100)
      }
      if (latestSert.tahun_sertifikasi) {
        updatePayload.tgl_keluar_sertifikasi_dosen = new Date(Number(latestSert.tahun_sertifikasi), 0, 1)
      }
    }

    await tx.tmst_dosen.update({
      where: { nik },
      data: updatePayload
    })

    // 3.2 Upsert Riwayat Pendidikan Formal
    for (const p of pendidikanList) {
      const univ = toText(p.nama_perguruan_tinggi, '-')
      const jenjangKode = sisterService.mapPendidikanToLocalId(p.jenjang_pendidikan || '')
      const thn = p.tahun_lulus ? String(p.tahun_lulus) : ''

      const existing = await tx.riwayat_pendidikan_dosen.findFirst({
        where: {
          nik,
          OR: [
            { asal_pendidikan: univ },
            { id_pendidikan: jenjangKode }
          ]
        }
      })

      if (existing) {
        await tx.riwayat_pendidikan_dosen.update({
          where: { id: existing.id },
          data: {
            id_pendidikan: jenjangKode,
            asal_pendidikan: univ,
            tahun_lulus: thn || existing.tahun_lulus,
            last_upload: new Date()
          }
        })
      } else {
        await tx.riwayat_pendidikan_dosen.create({
          data: {
            nik,
            id_pendidikan: jenjangKode,
            asal_pendidikan: univ,
            tahun_lulus: thn,
            last_upload: new Date()
          }
        })
      }

      // Sinkronkan juga ke tabel riwayat_pendidikan umum
      const numJenjang = Number(jenjangKode) || 4
      const existingUmum = await tx.riwayat_pendidikan.findFirst({
        where: {
          nik,
          OR: [
            { asal_pendidikan: univ },
            { id_pendidikan: numJenjang }
          ]
        }
      })
      if (existingUmum) {
        await tx.riwayat_pendidikan.update({
          where: { id: existingUmum.id },
          data: {
            id_pendidikan: numJenjang,
            asal_pendidikan: univ,
            tahun_lulus: thn || existingUmum.tahun_lulus,
            last_upload: new Date()
          }
        })
      } else {
        await tx.riwayat_pendidikan.create({
          data: {
            nik,
            id_pendidikan: numJenjang,
            asal_pendidikan: univ,
            tahun_lulus: thn,
            last_upload: new Date()
          }
        })
      }
    }

    // 3.3 Upsert Riwayat Jabatan Fungsional
    for (const j of jafungList) {
      const jafKode = sisterService.mapJafungToLocalId(j.jabatan_fungsional || '')
      const noSk = toText(j.sk, '-')
      const tmtVal = toText(j.tanggal_mulai, '-')

      const existing = await tx.riwayat_jafung.findFirst({
        where: {
          nik,
          OR: [
            { id_jafung: jafKode },
            ...(noSk !== '-' ? [{ no_sk: noSk }] : [])
          ]
        }
      })

      if (existing) {
        await tx.riwayat_jafung.update({
          where: { id: existing.id },
          data: {
            id_jafung: jafKode,
            no_sk: noSk !== '-' ? noSk : existing.no_sk,
            tmt: tmtVal !== '-' ? tmtVal : existing.tmt,
            last_upload: new Date()
          }
        })
      } else {
        await tx.riwayat_jafung.create({
          data: {
            nik,
            id_jafung: jafKode,
            no_sk: noSk,
            tmt: tmtVal,
            last_upload: new Date()
          }
        })
      }
    }

    // 3.4 Upsert Riwayat Kepangkatan
    for (const p of pangkatList) {
      const gol = toText(p.pangkat_golongan, '-')
      const noSk = toText(p.sk, '-')
      const tmtVal = toText(p.tanggal_mulai, '-')

      const existing = await tx.tmst_pangkat.findFirst({
        where: {
          nik,
          OR: [
            { pangkat: gol },
            ...(noSk !== '-' ? [{ no_sk: noSk }] : [])
          ]
        }
      })

      if (existing) {
        await tx.tmst_pangkat.update({
          where: { id: existing.id },
          data: {
            pangkat: gol,
            no_sk: noSk !== '-' ? noSk : existing.no_sk,
            tmt: tmtVal !== '-' ? tmtVal : existing.tmt,
            last_update: new Date()
          }
        })
      } else {
        await tx.tmst_pangkat.create({
          data: {
            nik,
            pangkat: gol,
            no_sk: noSk,
            tmt: tmtVal,
            last_update: new Date()
          }
        })
      }
    }

    // 3.5 Upsert Sertifikasi Dosen
    for (const s of sertifikasiList) {
      const reg = toText(s.nomor_registrasi || s.sk_sertifikasi, '-')
      const bidang = toText(s.bidang_studi, '-')
      const thn = s.tahun_sertifikasi ? String(s.tahun_sertifikasi) : ''
      const noSk = toText(s.sk_sertifikasi, '-')

      const existing = await tx.tmst_sertifikasi.findFirst({
        where: {
          nik,
          OR: [
            { no_sk: noSk },
            { no_reg_sertifikasi: reg }
          ]
        }
      })

      if (existing) {
        await tx.tmst_sertifikasi.update({
          where: { id: existing.id },
          data: {
            jenis_sertifikasi: toText(s.jenis_sertifikasi, 'Sertifikasi Dosen'),
            bidang_studi: bidang,
            no_reg_sertifikasi: reg,
            no_sk: noSk,
            tahun: thn || existing.tahun,
            last_update: new Date()
          }
        })
      } else {
        await tx.tmst_sertifikasi.create({
          data: {
            nik,
            jenis_sertifikasi: toText(s.jenis_sertifikasi, 'Sertifikasi Dosen'),
            bidang_studi: bidang,
            no_reg_sertifikasi: reg,
            no_sk: noSk,
            tahun: thn,
            last_update: new Date()
          }
        })
      }
    }

    // 3.6 Upsert Penelitian
    for (const item of penelitianList) {
      const idSister = item.id
      const judul = toText(item.judul, '-')
      const thn = item.tahun_pelaksanaan ? String(item.tahun_pelaksanaan) : ''
      const skemaText = toText(item.bidang_keilmuan, '-')

      const existing = await tx.riwayat_penelitian_dosen.findFirst({
        where: {
          nik,
          OR: [
            { id_penelitian_sister: idSister },
            { judul }
          ]
        }
      })

      if (existing) {
        await tx.riwayat_penelitian_dosen.update({
          where: { id: existing.id },
          data: {
            id_penelitian_sister: idSister,
            judul,
            tahun: thn || existing.tahun,
            skema: skemaText !== '-' ? skemaText : existing.skema,
            last_synced: new Date()
          }
        })
      } else {
        await tx.riwayat_penelitian_dosen.create({
          data: {
            nik,
            id_penelitian_sister: idSister,
            judul,
            tahun: thn,
            skema: skemaText,
            peran: 'Ketua / Anggota',
            sumber_dana: 'DIKTI / Internal',
            last_synced: new Date()
          }
        })
      }
    }

    // 3.7 Upsert Pengabdian
    for (const item of pengabdianList) {
      const idSister = item.id
      const judul = toText(item.judul, '-')
      const thn = item.tahun_pelaksanaan ? String(item.tahun_pelaksanaan) : ''
      const skemaText = toText(item.bidang_keilmuan, '-')

      const existing = await tx.riwayat_pengabdian_dosen.findFirst({
        where: {
          nik,
          OR: [
            { id_pengabdian_sister: idSister },
            { judul }
          ]
        }
      })

      if (existing) {
        await tx.riwayat_pengabdian_dosen.update({
          where: { id: existing.id },
          data: {
            id_pengabdian_sister: idSister,
            judul,
            tahun: thn || existing.tahun,
            skema: skemaText !== '-' ? skemaText : existing.skema,
            last_synced: new Date()
          }
        })
      } else {
        await tx.riwayat_pengabdian_dosen.create({
          data: {
            nik,
            id_pengabdian_sister: idSister,
            judul,
            tahun: thn,
            skema: skemaText,
            peran: 'Pelaksana',
            sumber_dana: 'DIKTI / Internal',
            last_synced: new Date()
          }
        })
      }
    }

    // 3.8 Upsert Publikasi Ilmiah
    for (const item of publikasiList) {
      const idSister = item.id
      const judul = toText(item.judul, '-')
      const namaJurnal = toText(item.bidang_keilmuan, '-')
      const kategori = toText(item.jenis_publikasi || item.quartile, 'Jurnal / Prosiding')

      const existing = await tx.riwayat_publikasi_dosen.findFirst({
        where: {
          nik,
          OR: [
            { id_publikasi_sister: idSister },
            { judul }
          ]
        }
      })

      if (existing) {
        await tx.riwayat_publikasi_dosen.update({
          where: { id: existing.id },
          data: {
            id_publikasi_sister: idSister,
            judul,
            kategori,
            nama_jurnal: namaJurnal !== '-' ? namaJurnal : existing.nama_jurnal,
            tahun: item.tanggal ? String(item.tanggal).slice(0, 4) : existing.tahun,
            last_synced: new Date()
          }
        })
      } else {
        await tx.riwayat_publikasi_dosen.create({
          data: {
            nik,
            id_publikasi_sister: idSister,
            judul,
            kategori,
            nama_jurnal: namaJurnal,
            tahun: item.tanggal ? String(item.tanggal).slice(0, 4) : '-',
            last_synced: new Date()
          }
        })
      }
    }

    // 3.9 Upsert Laporan Rekap BKD (Beban Kerja Dosen) SISTER
    for (const b of bkdReportList) {
      const rawSmt = String(b.id_smt || '')
      const tahunAjaran = rawSmt.length >= 4 ? `${rawSmt.slice(0, 4)}/${Number(rawSmt.slice(0, 4)) + 1}` : rawSmt
      const smtCode = rawSmt.slice(-1)
      const semester = smtCode === '1' ? 'Ganjil' : smtCode === '2' ? 'Genap' : smtCode

      const simpulan = b.simpulan_asesor === 'M' ? 'Memenuhi' : b.simpulan_asesor === 'T' ? 'Tidak Memenuhi' : (b.simpulan_asesor || 'Memenuhi')
      const statusBkd = b.simpulan_asesor || 'M'

      const existing = await tx.riwayat_bkd_dosen.findFirst({
        where: {
          nik,
          tahun_ajaran: tahunAjaran,
          semester
        }
      })

      const bkdData = {
        nik,
        tahun_ajaran: tahunAjaran,
        semester,
        status_bkd: statusBkd,
        sks_pendidikan: parseFloat(b.sks_kinerja_ajar || '0') || 0,
        sks_penelitian: parseFloat(b.sks_kinerja_lit || '0') || 0,
        sks_pengabdian: parseFloat(b.sks_kinerja_pengmas || '0') || 0,
        sks_penunjang: parseFloat(b.sks_kinerja_penunjang || '0') || 0,
        total_sks: parseFloat(b.sks_kinerja || '0') || 0,
        kesimpulan: simpulan,
        last_synced: new Date()
      }

      if (existing) {
        await tx.riwayat_bkd_dosen.update({
          where: { id: existing.id },
          data: bkdData
        })
      } else {
        await tx.riwayat_bkd_dosen.create({
          data: bkdData
        })
      }
    }

    // 4. Log Aktivitas
    await tx.activity_logs.create({
      data: {
        nik_operator: String(session.username),
        nama_operator: session.name,
        aksi: 'SYNC_SISTER_DOSEN',
        target_nik: nik,
        detail: `Sinkronisasi SISTER berhasil: ${pendidikanList.length} Pendidikan, ${jafungList.length} Jafung, ${pangkatList.length} Pangkat, ${sertifikasiList.length} Sertifikasi, ${publikasiList.length} Publikasi, ${penelitianList.length} Penelitian, ${pengabdianList.length} PkM diperbarui.`,
        created_at: new Date()
      }
    })
  })

  return {
    success: true,
    message: `Data dosen berhasil disinkronkan dari SISTER: ${pendidikanList.length} Pendidikan, ${jafungList.length} Jafung, ${pangkatList.length} Pangkat, ${sertifikasiList.length} Sertifikasi, ${publikasiList.length} Publikasi, ${penelitianList.length} Penelitian, ${pengabdianList.length} PkM.`,
    data: {
      nik,
      idSdm,
      syncedCounts: {
        pendidikan: pendidikanList.length,
        jafung: jafungList.length,
        pangkat: pangkatList.length,
        sertifikasi: sertifikasiList.length,
        penelitian: penelitianList.length,
        pengabdian: pengabdianList.length,
        publikasi: publikasiList.length
      },
      syncedAt: new Date()
    }
  }
})
