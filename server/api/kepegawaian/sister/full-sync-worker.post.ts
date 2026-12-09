// server/api/kepegawaian/sister/full-sync-worker.post.ts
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
    batchSize?: number
    offset?: number
    mode?: 'uncompleted_only' | 'all'
  }>(event)

  const batchSize = Math.min(Math.max(Number(body?.batchSize) || 10, 1), 25)
  const offset = Math.max(Number(body?.offset) || 0, 0)
  const mode = body?.mode || 'uncompleted_only'

  // Ambil dosen yang terhubung SISTER
  let targetLecturers: any[] = []

  if (mode === 'uncompleted_only') {
    // Prioritaskan dosen yang belum memiliki riwayat pendidikan atau jafung
    targetLecturers = await prisma.$queryRawUnsafe<any[]>(`
      SELECT d.nik, d.nama_dosen, d.nidn, d.nuptk, d.id_sdm_sister
      FROM tmst_dosen d
      WHERE d.id_sdm_sister IS NOT NULL 
        AND d.id_sdm_sister LIKE '%-%'
        AND (
          NOT EXISTS (SELECT 1 FROM riwayat_pendidikan_dosen p WHERE p.nik = d.nik)
          OR NOT EXISTS (SELECT 1 FROM tmst_jafung j WHERE j.nik = d.nik)
          OR NOT EXISTS (SELECT 1 FROM riwayat_bkd_dosen b WHERE b.nik = d.nik)
        )
      ORDER BY d.nik ASC
      LIMIT ? OFFSET ?;
    `, batchSize, offset)
  } else {
    targetLecturers = await prisma.$queryRawUnsafe<any[]>(`
      SELECT d.nik, d.nama_dosen, d.nidn, d.nuptk, d.id_sdm_sister
      FROM tmst_dosen d
      WHERE d.id_sdm_sister IS NOT NULL
        AND d.id_sdm_sister LIKE '%-%'
      ORDER BY d.nik ASC
      LIMIT ? OFFSET ?;
    `, batchSize, offset)
  }

  // Hitung total target dosen sesuai mode
  const totalTargetRaw: any = mode === 'all'
    ? await prisma.$queryRawUnsafe<any[]>(`
        SELECT COUNT(*) as target_count
        FROM tmst_dosen d
        WHERE d.id_sdm_sister IS NOT NULL
          AND d.id_sdm_sister LIKE '%-%';
      `)
    : await prisma.$queryRawUnsafe<any[]>(`
        SELECT COUNT(*) as target_count
        FROM tmst_dosen d
        WHERE d.id_sdm_sister IS NOT NULL 
          AND d.id_sdm_sister LIKE '%-%'
          AND (
            NOT EXISTS (SELECT 1 FROM riwayat_pendidikan_dosen p WHERE p.nik = d.nik)
            OR NOT EXISTS (SELECT 1 FROM tmst_jafung j WHERE j.nik = d.nik)
            OR NOT EXISTS (SELECT 1 FROM riwayat_bkd_dosen b WHERE b.nik = d.nik)
          );
      `)
  const totalTarget = Number(totalTargetRaw?.[0]?.target_count) || 0

  if (targetLecturers.length === 0) {
    return {
      success: true,
      done: true,
      processed: 0,
      remaining: 0,
      totalLecturers: totalTarget,
      totalPending: 0,
      message: 'Seluruh dosen SISTER telah memiliki data portofolio & riwayat lengkap.',
      results: []
    }
  }

  const results: Array<{ nik: string; name: string; status: 'ok' | 'error'; counts?: any; error?: string }> = []

  for (const lec of targetLecturers) {
    const nik = lec.nik
    const idSdm = lec.id_sdm_sister

    try {
      // 1. Tarik seluruh data dari SISTER secara paralel
      const [
        pendidikanList,
        jafungList,
        pangkatList,
        sertifikasiList,
        penelitianList,
        pengabdianList,
        publikasiList,
        profilPribadi,
        kependudukan,
        alamatPribadi,
        bkdReportList
      ] = await Promise.all([
        sisterService.getPendidikan(idSdm).catch(() => []),
        sisterService.getJabatanFungsional(idSdm).catch(() => []),
        sisterService.getKepangkatan(idSdm).catch(() => []),
        sisterService.getSertifikasi(idSdm).catch(() => []),
        sisterService.getPenelitian(idSdm).catch(() => []),
        sisterService.getPengabdian(idSdm).catch(() => []),
        sisterService.getPublikasi(idSdm).catch(() => []),
        sisterService.getDataPribadiProfil(idSdm).catch(() => null),
        sisterService.getDataPribadiKependudukan(idSdm).catch(() => null),
        sisterService.getDataPribadiAlamat(idSdm).catch(() => null),
        sisterService.getLaporanBkd(idSdm).catch(() => [])
      ])

      // Hitung jenjang & jafung tertinggi
      let highestJenjangKode: number | null = null
      for (const p of pendidikanList) {
        const k = sisterService.mapJenjangToKode(p.jenjang_pendidikan || '')
        if (!highestJenjangKode || k > highestJenjangKode) highestJenjangKode = k
      }

      let highestJafungId: string | null = null
      for (const j of jafungList) {
        const jId = sisterService.mapJafungToLocalId(j.jabatan_fungsional || '')
        if (!highestJafungId || Number(jId) > Number(highestJafungId)) highestJafungId = jId
      }

      const latestSert = sertifikasiList[0] || null

      // Simpan ke database
      await prisma.$transaction(async (tx) => {
        // Update biodata dosen
        const updatePayload: any = {
          last_synced_sister: new Date(),
          sister_sync_status: 'synced'
        }

        if (profilPribadi?.jenis_kelamin) {
          updatePayload.jenis_kelamin = profilPribadi.jenis_kelamin.toUpperCase().startsWith('P') ? 'P' : 'L'
        }
        if (profilPribadi?.tempat_lahir) updatePayload.tempat_lahir = profilPribadi.tempat_lahir.slice(0, 100)
        if (profilPribadi?.tanggal_lahir) updatePayload.tanggal_lahir = new Date(profilPribadi.tanggal_lahir)
        if (kependudukan?.nik) updatePayload.nomor_ktp = kependudukan.nik.slice(0, 50)
        if (kependudukan?.agama) updatePayload.agama = kependudukan.agama.slice(0, 50)
        if (alamatPribadi?.alamat) {
          updatePayload.alamat = [alamatPribadi.alamat, alamatPribadi.kelurahan ? `Kel. ${alamatPribadi.kelurahan}` : '', alamatPribadi.kota_kabupaten || ''].filter(Boolean).join(', ').slice(0, 255)
        }
        if (alamatPribadi?.telepon_hp) updatePayload.telepon = alamatPribadi.telepon_hp.slice(0, 50)
        if (highestJenjangKode) updatePayload.kode_jenjang_pendidikan = highestJenjangKode
        if (highestJafungId) updatePayload.kode_jabatan_akademik = highestJafungId

        if (latestSert) {
          const serdosVal = latestSert.nomor_registrasi || latestSert.sk_sertifikasi
          if (serdosVal) updatePayload.no_sertifikasi_dosen = String(serdosVal).trim().slice(0, 100)
          if (latestSert.tahun_sertifikasi) {
            updatePayload.tgl_keluar_sertifikasi_dosen = new Date(Number(latestSert.tahun_sertifikasi), 0, 1)
          }
        }

        await tx.tmst_dosen.update({
          where: { nik },
          data: updatePayload
        })

        // Pendidikan
        for (const p of pendidikanList) {
          const univ = toText(p.nama_perguruan_tinggi, '-')
          const jenjangKode = sisterService.mapPendidikanToLocalId(p.jenjang_pendidikan || '')
          const thn = p.tahun_lulus ? String(p.tahun_lulus) : ''

          const existing = await tx.riwayat_pendidikan_dosen.findFirst({
            where: {
              nik,
              OR: [{ asal_pendidikan: univ }, { id_pendidikan: jenjangKode }]
            }
          })
          if (existing) {
            await tx.riwayat_pendidikan_dosen.update({
              where: { id: existing.id },
              data: {
                id_pendidikan: jenjangKode,
                asal_pendidikan: univ !== '-' ? univ : existing.asal_pendidikan,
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
        }

        // Jafung
        for (const j of jafungList) {
          const jafKode = sisterService.mapJafungToLocalId(j.jabatan_fungsional || '')
          const noSk = toText(j.sk, '-')
          const tmtVal = toText(j.tanggal_mulai, '-')

          const existing = await tx.riwayat_jafung.findFirst({
            where: {
              nik,
              OR: [{ id_jafung: jafKode }, ...(noSk !== '-' ? [{ no_sk: noSk }] : [])]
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

        // Pangkat
        for (const p of pangkatList) {
          const gol = toText(p.pangkat_golongan, '-')
          const noSk = toText(p.sk, '-')
          const tmtVal = toText(p.tanggal_mulai, '-')

          const existing = await tx.tmst_pangkat.findFirst({
            where: {
              nik,
              OR: [{ pangkat: gol }, ...(noSk !== '-' ? [{ no_sk: noSk }] : [])]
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

        // Penelitian
        for (const item of penelitianList) {
          const idSister = item.id
          const judul = toText(item.judul, '-')
          const thn = item.tahun_pelaksanaan ? String(item.tahun_pelaksanaan) : ''
          const skemaText = toText(item.bidang_keilmuan, '-')

          const existing = await tx.riwayat_penelitian_dosen.findFirst({
            where: {
              nik,
              OR: [{ id_penelitian_sister: idSister }, { judul }]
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

        // Pengabdian
        for (const item of pengabdianList) {
          const idSister = item.id
          const judul = toText(item.judul, '-')
          const thn = item.tahun_pelaksanaan ? String(item.tahun_pelaksanaan) : ''
          const skemaText = toText(item.bidang_keilmuan, '-')

          const existing = await tx.riwayat_pengabdian_dosen.findFirst({
            where: {
              nik,
              OR: [{ id_pengabdian_sister: idSister }, { judul }]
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

        // Publikasi
        for (const item of publikasiList) {
          const idSister = item.id
          const judul = toText(item.judul, '-')
          const namaJurnal = toText(item.bidang_keilmuan, '-')
          const kategori = toText(item.jenis_publikasi || item.quartile, 'Jurnal / Prosiding')

          const existing = await tx.riwayat_publikasi_dosen.findFirst({
            where: {
              nik,
              OR: [{ id_publikasi_sister: idSister }, { judul }]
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

        // BKD
        for (const b of bkdReportList) {
          const rawSmt = String(b.id_smt || '')
          const tahunAjaran = rawSmt.length >= 4 ? `${rawSmt.slice(0, 4)}/${Number(rawSmt.slice(0, 4)) + 1}` : rawSmt
          const smtCode = rawSmt.slice(-1)
          const semester = smtCode === '1' ? 'Ganjil' : smtCode === '2' ? 'Genap' : smtCode
          const simpulan = b.simpulan_asesor === 'M' ? 'Memenuhi' : b.simpulan_asesor === 'T' ? 'Tidak Memenuhi' : (b.simpulan_asesor || 'Memenuhi')
          const statusBkd = b.simpulan_asesor || 'M'

          const existing = await tx.riwayat_bkd_dosen.findFirst({
            where: { nik, tahun_ajaran: tahunAjaran, semester }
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
            await tx.riwayat_bkd_dosen.update({ where: { id: existing.id }, data: bkdData })
          } else {
            await tx.riwayat_bkd_dosen.create({ data: bkdData })
          }
        }
      })

      results.push({
        nik,
        name: lec.nama_dosen,
        status: 'ok',
        counts: {
          pendidikan: pendidikanList.length,
          jafung: jafungList.length,
          pangkat: pangkatList.length,
          bkd: bkdReportList.length,
          penelitian: penelitianList.length,
          pengabdian: pengabdianList.length,
          publikasi: publikasiList.length
        }
      })
    } catch (err: any) {
      results.push({
        nik,
        name: lec.nama_dosen,
        status: 'error',
        error: err?.message || 'Error sync'
      })
    }
  }

  // Hitung sisa berdasarkan mode
  let remaining = 0
  if (mode === 'all') {
    remaining = Math.max(totalTarget - (offset + results.length), 0)
  } else {
    const remainingRaw: any = await prisma.$queryRawUnsafe<any[]>(`
      SELECT COUNT(*) as pending_count
      FROM tmst_dosen d
      WHERE d.id_sdm_sister IS NOT NULL 
        AND d.id_sdm_sister LIKE '%-%'
        AND (
          NOT EXISTS (SELECT 1 FROM riwayat_pendidikan_dosen p WHERE p.nik = d.nik)
          OR NOT EXISTS (SELECT 1 FROM tmst_jafung j WHERE j.nik = d.nik)
          OR NOT EXISTS (SELECT 1 FROM riwayat_bkd_dosen b WHERE b.nik = d.nik)
        );
    `)
    remaining = Number(remainingRaw?.[0]?.pending_count) || 0
  }

  return {
    success: true,
    done: remaining === 0 || results.length === 0,
    processed: results.length,
    remaining,
    totalLecturers: totalTarget,
    totalInitial: totalTarget,
    nextOffset: offset + results.length,
    message: `Batch selesai: ${results.filter(r => r.status === 'ok').length} dosen berhasil ditarik portofolionya. Sisa antrean: ${remaining} dosen.`,
    results
  }
})

