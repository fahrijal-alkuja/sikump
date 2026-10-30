// server/api/kepegawaian/[nik]/status.patch.ts
import { defineEventHandler, readMultipartFormData, readBody, createError, getRouterParam } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { prisma } from '../../../utils/prisma'
import { writeFile } from 'fs/promises'
import path from 'path'
import { getStoragePath } from '../../../utils/storage'
import { logActivity } from '../../../utils/logger'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const nik = getRouterParam(event, 'nik')

  if (!nik) {
    throw createError({ statusCode: 400, statusMessage: 'NIK diperlukan' })
  }

  const contentType = event.node.req.headers['content-type'] || ''
  let statusAktif = ''
  let nomorSk = ''
  let tmt = ''
  let keterangan = ''
  let uploadSkName: string | null = null

  if (contentType.includes('multipart/form-data')) {
    const formData = await readMultipartFormData(event)
    if (formData) {
      for (const item of formData) {
        if (item.name && item.data) {
          if (item.filename && item.name === 'upload_sk') {
            const ext = path.extname(item.filename)
            const fileName = `SK_STATUS_${nik}_${Date.now()}${ext}`
            const skDir = getStoragePath('sk')
            await writeFile(path.join(skDir, fileName), item.data)
            uploadSkName = fileName
          } else {
            const val = item.data.toString().trim()
            if (item.name === 'status_aktif') statusAktif = val
            if (item.name === 'nomor_sk') nomorSk = val
            if (item.name === 'tmt') tmt = val
            if (item.name === 'keterangan') keterangan = val
          }
        }
      }
    }
  } else {
    const body = await readBody(event)
    statusAktif = String(body?.status_aktif || '').trim()
    nomorSk = String(body?.nomor_sk || '').trim()
    tmt = String(body?.tmt || '').trim()
    keterangan = String(body?.keterangan || '').trim()
  }

  if (!statusAktif) {
    throw createError({ statusCode: 400, statusMessage: 'Status keaktifan baru harus dipilih.' })
  }

  // 1. Cek apakah dosen atau karyawan
  const dosen: any = await prisma.tmst_dosen.findUnique({ where: { nik } })
  const karyawan: any = !dosen ? await prisma.tmst_karyawan.findUnique({ where: { nik } }) : null

  if (!dosen && !karyawan) {
    throw createError({ statusCode: 404, statusMessage: 'Data pegawai tidak ditemukan.' })
  }

  const namaPegawai = dosen ? dosen.nama_dosen : karyawan.nama
  const jenisPegawai = dosen ? 'DOSEN' : 'TENDIK'

  // Mapping label status
  const statusLabels: Record<string, string> = {
    '1': 'Aktif',
    '0': 'Non-Aktif / Keluar',
    '2': 'Tugas Belajar',
    '3': 'Izin Belajar',
    '4': 'Cuti',
    '5': 'Non-Aktif / Keluar'
  }
  const statusLabel = statusLabels[statusAktif] || statusAktif

  // 2. Update status_aktif di tabel master
  if (dosen) {
    await prisma.tmst_dosen.update({
      where: { nik },
      data: { status_aktif: statusAktif }
    })
  } else {
    await prisma.tmst_karyawan.update({
      where: { nik },
      data: { status_aktif: statusAktif }
    })
  }

  // 3. Catat di riwayat_pengangkatan jika ada dokumen SK atau nomor SK
  if (uploadSkName || nomorSk) {
    const todayStr = new Date().toISOString().slice(0, 10).split('-').reverse().join('-')
    await prisma.$executeRaw`
      INSERT INTO riwayat_pengangkatan 
      (nik, status_kepegawaian, status_keaktivan, tmt, nomor_sk, upload_sk, lembaga_pengangkat, sumber_gaji, last_upload)
      VALUES 
      (${nik}, ${keterangan || jenisPegawai}, ${statusLabel}, ${tmt || todayStr}, ${nomorSk || '-'}, ${uploadSkName || ''}, 'Universitas Kutai Kartanegara', 'Yayasan Kutai Kartanegara', NOW())
    `
  }

  // 4. Catat Log Aktivitas
  await logActivity(
    event,
    `UPDATE_STATUS_${jenisPegawai}`,
    nik,
    `Mengubah status keaktifan ${namaPegawai} menjadi "${statusLabel}"${nomorSk ? ` (No. SK: ${nomorSk})` : ''}`
  )

  return {
    success: true,
    message: `Status keaktifan ${namaPegawai} berhasil diubah menjadi ${statusLabel}.`,
    data: {
      nik,
      status_aktif: statusAktif,
      status_label: statusLabel,
      upload_sk: uploadSkName
    }
  }
})

