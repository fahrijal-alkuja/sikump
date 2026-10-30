// server/api/kepegawaian/sister/diff.get.ts
import { defineEventHandler, getQuery, createError } from 'h3'
import { prisma } from '~~/server/utils/prisma'
import { requireSelfOrAdmin } from '~~/server/utils/auth'
import { sisterService } from '~~/server/utils/sister'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const nik = String(query.nik || '').trim()

  if (!nik) {
    throw createError({ statusCode: 400, message: 'Parameter NIK diperlukan' })
  }

  requireSelfOrAdmin(event, nik)

  // 1. Fetch Local Dosen Data
  const dosen = await prisma.tmst_dosen.findUnique({
    where: { nik }
  })

  if (!dosen) {
    throw createError({ statusCode: 404, message: 'Data dosen lokal tidak ditemukan' })
  }

  // 1. Fetch Local Data
  const [
    localJafungRaw,
    localPangkatRaw,
    localPendidikan,
    localPenelitian,
    localPengabdian,
    localPublikasi,
    localBkd
  ] = await Promise.all([
    prisma.$queryRawUnsafe<any[]>(`
      SELECT j.*, ref.nama as nama_jafung
      FROM tmst_jafung j
      LEFT JOIN tref_jafung ref ON CAST(j.id_jafung AS UNSIGNED) = ref.id
      WHERE j.nik = ?
      ORDER BY j.tmt DESC, j.id DESC
    `, nik),
    prisma.tmst_pangkat.findMany({ where: { nik }, orderBy: [{ tmt: 'desc' }, { id: 'desc' }] }),
    prisma.riwayat_pendidikan_dosen.findMany({ where: { nik }, orderBy: { id: 'desc' } }),
    prisma.riwayat_penelitian_dosen.findMany({ where: { nik }, orderBy: { id: 'desc' } }),
    prisma.riwayat_pengabdian_dosen.findMany({ where: { nik }, orderBy: { id: 'desc' } }),
    prisma.riwayat_publikasi_dosen.findMany({ where: { nik }, orderBy: { id: 'desc' } }),
    prisma.riwayat_bkd_dosen.findMany({ where: { nik }, orderBy: { id: 'desc' } })
  ])

  const localJafung = localJafungRaw || []
  const localPangkat = localPangkatRaw || []

  // 2. Fetch Live SISTER Data
  let sisterData: any = null
  let sisterConnectionStatus: 'connected' | 'auth_failed' | 'not_found' = 'connected'
  let sisterErrorMessage: string | null = null

  try {
    let sdmItem = null
    if (dosen.id_sdm_sister && dosen.id_sdm_sister.includes('-')) {
      const allSdm = await sisterService.getDaftarSdm()
      sdmItem = allSdm.find((s) => s.id_sdm === dosen.id_sdm_sister) || null
    }

    if (!sdmItem) {
      sdmItem = await sisterService.resolveIdSdm(dosen.nidn || dosen.nuptk || '', dosen.nama_dosen || undefined)
    }

    if (sdmItem) {
      const idSdm = sdmItem.id_sdm

      const [pendidikan, jafung, kepangkatan, sertifikasi, penelitian, pengabdian, publikasi, penugasan] =
        await Promise.all([
          sisterService.getPendidikan(idSdm).catch(() => []),
          sisterService.getJabatanFungsional(idSdm).catch(() => []),
          sisterService.getKepangkatan(idSdm).catch(() => []),
          sisterService.getSertifikasi(idSdm).catch(() => []),
          sisterService.getPenelitian(idSdm).catch(() => []),
          sisterService.getPengabdian(idSdm).catch(() => []),
          sisterService.getPublikasi(idSdm).catch(() => []),
          sisterService.getPenugasan(idSdm).catch(() => [])
        ])

      sisterData = {
        profile: {
          id_sdm: idSdm,
          nama: sdmItem.nama_sdm,
          nidn: sdmItem.nidn || '-',
          nuptk: sdmItem.nuptk || '-',
          nip: sdmItem.nip || '-',
          status_aktif: sdmItem.nama_status_aktif || 'Aktif',
          status_pegawai: sdmItem.nama_status_pegawai || '-',
          unit_kerja: penugasan[0]?.unit_kerja || '-'
        },
        pendidikan,
        jafung,
        pangkat: kepangkatan,
        sertifikasi,
        penelitian,
        pengabdian,
        publikasi,
        penugasan
      }
    } else {
      sisterConnectionStatus = 'not_found'
      sisterErrorMessage = `Data dosen dengan NIDN ${dosen.nidn || '-'} belum ditemukan pada daftar 129 SDM resmi SISTER Kemdiktisaintek.`
    }
  } catch (err: any) {
    sisterConnectionStatus = 'auth_failed'
    sisterErrorMessage = err?.statusMessage || err?.message || 'Gagal menghubungi SISTER'
  }

  // Fallback visual jika data belum terhubung
  if (!sisterData) {
    sisterData = {
      profile: {
        id_sdm: dosen.id_sdm_sister || '-',
        nama: dosen.nama_dosen,
        nidn: dosen.nidn || '-',
        nuptk: dosen.nuptk || '-',
        status_aktif: dosen.status_aktif === '1' ? 'Aktif' : 'Cuti/Non-Aktif'
      },
      pendidikan: localPendidikan.map((p) => ({
        jenjang_pendidikan: p.id_pendidikan || 'S2',
        nama_perguruan_tinggi: p.asal_pendidikan || '-',
        tahun_lulus: p.tahun_lulus || '-'
      })),
      jafung: localJafung.map((j) => ({
        jabatan_fungsional: j.id_jafung || 'Asisten Ahli',
        sk: j.no_sk || '-',
        tanggal_mulai: j.tmt || '-'
      })),
      pangkat: localPangkat.map((p) => ({
        pangkat_golongan: p.pangkat || 'Penata Muda / III-a',
        sk: p.no_sk || '-',
        tanggal_mulai: p.tmt || '-'
      })),
      penelitian: localPenelitian,
      pengabdian: localPengabdian,
      publikasi: localPublikasi
    }
  }

  // 3. Field-by-Field Diff Comparisons
  const jafungNameMap: Record<string, string> = {
    '1': 'Asisten Ahli',
    '2': 'Lektor',
    '3': 'Lektor Kepala',
    '4': 'Profesor'
  }
  const rawLocalJafungId = String(localJafung[0]?.id_jafung || '').trim()
  const rawLocalJafungName = localJafung[0]?.nama_jafung ? String(localJafung[0].nama_jafung).trim() : (jafungNameMap[rawLocalJafungId] || rawLocalJafungId || '-')
  const latestSisterJafung = sisterData.jafung?.[0]?.jabatan_fungsional || '-'
  const latestLocalJafung = rawLocalJafungName

  const latestSisterPangkat = sisterData.pangkat?.[0]?.pangkat_golongan || '-'
  const latestLocalPangkat = localPangkat[0]?.pangkat || '-'

  // Normalisasi pembanding jafung (abaikan spasi / huruf besar kecil)
  const normLocalJaf = latestLocalJafung.toLowerCase().replace(/[^a-z]/g, '')
  const normSisterJaf = latestSisterJafung.toLowerCase().replace(/[^a-z]/g, '')
  const isJafungMatch = normLocalJaf && normSisterJaf ? (normLocalJaf === normSisterJaf || normLocalJaf.includes(normSisterJaf) || normSisterJaf.includes(normLocalJaf)) : false

  // Normalisasi pembanding pangkat
  const normLocalPkt = latestLocalPangkat.toLowerCase().replace(/[^a-z0-9]/g, '')
  const normSisterPkt = latestSisterPangkat.toLowerCase().replace(/[^a-z0-9]/g, '')
  const isPangkatMatch = normLocalPkt && normSisterPkt ? (normLocalPkt === normSisterPkt || normLocalPkt.includes(normSisterPkt) || normSisterPkt.includes(normLocalPkt)) : false

  const fieldDiffs = [
    {
      field: 'NIDN',
      local: dosen.nidn || '-',
      sister: sisterData.profile?.nidn || '-',
      match: (dosen.nidn || '').trim() === (sisterData.profile?.nidn || '').trim()
    },
    {
      field: 'Nama Dosen',
      local: dosen.nama_dosen || '-',
      sister: sisterData.profile?.nama || '-',
      match: (dosen.nama_dosen || '').trim().toLowerCase() === (sisterData.profile?.nama || '').trim().toLowerCase()
    },
    {
      field: 'NUPTK',
      local: dosen.nuptk || '-',
      sister: sisterData.profile?.nuptk || '-',
      match: (dosen.nuptk || '').trim() === (sisterData.profile?.nuptk || '').trim()
    },
    {
      field: 'Jabatan Fungsional Terakhir',
      local: latestLocalJafung,
      sister: latestSisterJafung,
      match: isJafungMatch
    },
    {
      field: 'Pangkat / Golongan Terakhir',
      local: latestLocalPangkat,
      sister: latestSisterPangkat,
      match: isPangkatMatch
    }
  ]

  const totalDifferences = fieldDiffs.filter((f) => !f.match).length

  return {
    success: true,
    data: {
      nik,
      id_sdm_sister: sisterData.profile?.id_sdm || dosen.id_sdm_sister,
      last_synced_sister: dosen.last_synced_sister,
      sisterConnectionStatus,
      sisterErrorMessage,
      totalDifferences,
      fieldDiffs,
      local: {
        dosen,
        jafung: localJafung,
        pangkat: localPangkat,
        pendidikan: localPendidikan,
        penelitian: localPenelitian,
        pengabdian: localPengabdian,
        publikasi: localPublikasi,
        bkd: localBkd
      },
      sister: sisterData
    }
  }
})
