import { defineEventHandler, readMultipartFormData, getRouterParam, createError } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { prisma } from '../../../utils/prisma'
import { getStoragePath } from '../../../utils/storage'
import { logActivity } from '../../../utils/logger'
import fs from 'node:fs'
import path from 'node:path'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const nik = getRouterParam(event, 'nik')
  if (!nik) {
    throw createError({ statusCode: 400, statusMessage: 'NIK pegawai wajib disertakan' })
  }

  const parts = await readMultipartFormData(event)
  if (!parts) {
    throw createError({ statusCode: 400, statusMessage: 'Payload form tidak valid' })
  }

  const fields: Record<string, string> = {}
  let uploadedFilename: string | null = null

  for (const part of parts) {
    if (!part.name) continue
    if (part.filename) {
      const ext = path.extname(part.filename) || '.pdf'
      const fileName = `mutasi_${nik}_${Date.now()}${ext}`
      const uploadDir = getStoragePath('skMutasi')
      fs.writeFileSync(path.join(uploadDir, fileName), part.data)
      uploadedFilename = fileName
    } else {
      fields[part.name] = part.data.toString().trim()
    }
  }

  const idBiroBaru = fields.id_biro_baru
  const idJabatanBaru = fields.id_jabatan_baru || null
  const noSk = fields.no_sk || ''
  const tmt = fields.tmt || new Date().toISOString().slice(0, 10)
  const tanggalSkRaw = fields.tanggal_sk || tmt

  if (!idBiroBaru) {
    throw createError({ statusCode: 400, statusMessage: 'Unit / Biro tujuan wajib dipilih' })
  }

  const karyawan = await prisma.tmst_karyawan.findUnique({ where: { nik } })
  if (!karyawan) {
    throw createError({ statusCode: 404, statusMessage: 'Data tendik tidak ditemukan' })
  }

  const biroBaru = await prisma.tmst_biro.findFirst({ where: { id_biro: idBiroBaru } })
  if (!biroBaru) {
    throw createError({ statusCode: 404, statusMessage: 'Unit / Biro tujuan tidak valid' })
  }

  const latestJabatan = await prisma.riwayat_jabatan.findFirst({
    where: { nik },
    orderBy: { id: 'desc' }
  })

  let namaBiroLama = 'Belum Ditetapkan'
  if (latestJabatan?.id_biro) {
    const biroLama = await prisma.tmst_biro.findFirst({ where: { id_biro: latestJabatan.id_biro } })
    if (biroLama?.nama_biro) namaBiroLama = biroLama.nama_biro
  }

  const parsedTanggalSk = tanggalSkRaw ? new Date(tanggalSkRaw) : new Date()
  const safeTanggalSk = isNaN(parsedTanggalSk.getTime()) ? new Date() : parsedTanggalSk

  await prisma.$transaction(async (tx) => {
    // 1. Nonaktifkan riwayat jabatan aktif sebelumnya
    await tx.riwayat_jabatan.updateMany({
      where: { nik, is_aktiv: { in: ['Y', '1'] } },
      data: { is_aktiv: 'N', tanggal_keluar: safeTanggalSk }
    })

    // 2. Buat riwayat jabatan baru dengan status mutasi ('2')
    await tx.riwayat_jabatan.create({
      data: {
        nik,
        id_biro: idBiroBaru,
        id_jabatan: idJabatanBaru || latestJabatan?.id_jabatan || null,
        no_sk: noSk,
        tmt,
        tanggal_sk: safeTanggalSk,
        ikatan_kerja: karyawan.ikatan_kerja || latestJabatan?.ikatan_kerja || '1',
        upload_sk: uploadedFilename,
        is_aktiv: 'Y',
        status: '2'
      }
    })

    // 3. Catat ke riwayat_mutasi
    await tx.riwayat_mutasi.create({
      data: {
        nik,
        tempat_lama: namaBiroLama,
        tempat_baru: biroBaru.nama_biro,
        tanggal_mutasi: tmt,
        upload_sk_mutasi: uploadedFilename
      }
    })
  })

  await logActivity(
    event,
    'MUTASI_TENDIK',
    nik,
    `Mutasi ${karyawan.nama || nik}: ${namaBiroLama} -> ${biroBaru.nama_biro} (SK: ${noSk || '-'})`
  )

  return {
    success: true,
    message: `${karyawan.nama || nik} berhasil dimutasi ke ${biroBaru.nama_biro}`
  }
})
