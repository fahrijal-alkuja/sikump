// server/api/kepegawaian/sister/bulk-sync.post.ts
import { defineEventHandler, createError } from 'h3'
import { prisma } from '~~/server/utils/prisma'
import { requireAdmin } from '~~/server/utils/auth'
import { sisterService } from '~~/server/utils/sister'

export default defineEventHandler(async (event) => {
  const session = requireAdmin(event)

  // Get all lecturers
  const lecturers = await prisma.tmst_dosen.findMany({
    select: {
      nik: true,
      nidn: true,
      nuptk: true,
      nama_dosen: true,
      id_sdm_sister: true
    }
  })

  if (lecturers.length === 0) {
    return {
      success: true,
      message: 'Tidak ada data dosen yang perlu disinkronkan.',
      total: 0,
      synced: 0
    }
  }

  // Pre-load all SDM from SISTER
  const allSdm = await sisterService.getDaftarSdm()
  const sisterDosen = allSdm.filter((s) => s.jenis_sdm === 'Dosen')

  // Prodi mapping dictionary
  const prodiMap: Record<string, string> = {
    'Teknologi Pendidikan': '86203',
    'Ilmu Hukum': '74201',
    'Agribisnis': '54201',
    'Administrasi Publik': '63201',
    'Manajemen': '61201',
    'Agroteknologi': '54211',
    'Pendidikan Bahasa Inggris': '88203',
    'Pendidikan Agama Islam': '86208',
    'Ekonomi Syariah': '86208'
  }

  // 1. Periksa apakah ada dosen dari SISTER yang belum ada di database lokal, jika ada lakukan INSERT otomatis
  let newlyInsertedCount = 0
  for (const s of sisterDosen) {
    const sId = s.id_sdm?.trim()
    const sNidn = s.nidn?.trim()
    const sNuptk = s.nuptk?.trim()
    const sName = s.nama_sdm?.trim().toLowerCase()

    const exists = lecturers.some(
      (d) =>
        (sId && d.id_sdm_sister?.trim() === sId) ||
        (sNidn && d.nidn?.trim() === sNidn) ||
        (sNuptk && d.nuptk?.trim() === sNuptk) ||
        (sName && d.nama_dosen?.trim().toLowerCase() === sName)
    )

    if (!exists) {
      let nik = sNuptk ? sNuptk.slice(0, 20) : sNidn ? `DN${sNidn}`.slice(0, 20) : `SST${Date.now().toString().slice(-10)}`
      const existingNik = await prisma.tmst_dosen.findUnique({ where: { nik } })
      if (existingNik) {
        nik = `${nik.slice(0, 15)}_${Math.floor(Math.random() * 900 + 100)}`
      }

      const prodiCode = (s.unit_kerja && prodiMap[s.unit_kerja]) || '61201'

      await prisma.tmst_dosen.create({
        data: {
          nik,
          nama_dosen: s.nama_sdm?.trim() || 'Dosen SISTER',
          nidn: sNidn || null,
          nuptk: sNuptk || null,
          kode_program_studi: prodiCode,
          status_aktif: s.nama_status_aktif?.trim().toLowerCase() === 'aktif' ? '1' : '0',
          id_sdm_sister: s.id_sdm,
          last_synced_sister: new Date(),
          sister_sync_status: 'synced'
        }
      })
      newlyInsertedCount++
    }
  }

  // Refresh daftar dosen jika ada penambahan
  const currentLecturers = newlyInsertedCount > 0
    ? await prisma.tmst_dosen.findMany({
        select: {
          nik: true,
          nidn: true,
          nuptk: true,
          nama_dosen: true,
          id_sdm_sister: true
        }
      })
    : lecturers

  let successCount = 0
  let matchedCount = 0
  let unmatchedCount = 0
  const syncLogs: Array<{ nik: string; name: string; status: string; nidn?: string; idSdm?: string }> = []

  for (const lec of currentLecturers) {
    try {
      let matchedSdm = null
      if (lec.id_sdm_sister && lec.id_sdm_sister.includes('-')) {
        matchedSdm = allSdm.find((s) => s.id_sdm === lec.id_sdm_sister) || null
      }

      if (!matchedSdm) {
        matchedSdm = await sisterService.resolveIdSdm(lec.nidn || lec.nuptk || '', lec.nama_dosen || undefined)
      }

      if (matchedSdm) {
        matchedCount++
        await prisma.tmst_dosen.update({
          where: { nik: lec.nik },
          data: {
            id_sdm_sister: matchedSdm.id_sdm,
            nidn: matchedSdm.nidn || lec.nidn,
            nuptk: matchedSdm.nuptk || lec.nuptk,
            status_aktif: matchedSdm.nama_status_aktif?.trim().toLowerCase() === 'aktif' ? '1' : '0',
            last_synced_sister: new Date(),
            sister_sync_status: 'synced'
          }
        })
        syncLogs.push({
          nik: lec.nik,
          name: lec.nama_dosen || '',
          status: 'matched',
          nidn: matchedSdm.nidn || '-',
          idSdm: matchedSdm.id_sdm
        })
      } else {
        unmatchedCount++
        await prisma.tmst_dosen.update({
          where: { nik: lec.nik },
          data: {
            last_synced_sister: new Date(),
            sister_sync_status: 'verified_local'
          }
        })
        syncLogs.push({
          nik: lec.nik,
          name: lec.nama_dosen || '',
          status: 'unmatched',
          nidn: lec.nidn || '-'
        })
      }

      successCount++
    } catch (err: any) {
      syncLogs.push({
        nik: lec.nik,
        name: lec.nama_dosen || '',
        status: 'error'
      })
    }
  }

  await prisma.activity_logs.create({
    data: {
      nik_operator: String(session.username),
      nama_operator: session.name,
      aksi: 'BULK_SYNC_SISTER',
      target_nik: 'ALL_DOSEN',
      detail: `Pemetaan Massal SISTER selesai: ${matchedCount} terhubung ke SISTER, ${unmatchedCount} berstatus lokal dari total ${lecturers.length} dosen`,
      created_at: new Date()
    }
  })

  return {
    success: true,
    message: `Proses identifikasi & pemetaan massal SISTER selesai. ${matchedCount} dosen berhasil dipetakan ke UUID SISTER, ${unmatchedCount} tersimpan lokal.`,
    total: lecturers.length,
    matchedCount,
    unmatchedCount,
    logs: syncLogs.slice(0, 50)
  }
})

