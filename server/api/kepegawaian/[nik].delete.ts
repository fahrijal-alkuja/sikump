// server/api/kepegawaian/[nik].delete.ts
import { defineEventHandler, createError, getRouterParam } from 'h3'
import { requireAdmin } from '../../utils/auth'
import { prisma } from '../../utils/prisma'
import { logActivity } from '../../utils/logger'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const nik = getRouterParam(event, 'nik')
  
  if (!nik) {
    throw createError({ statusCode: 400, statusMessage: 'NIK diperlukan' })
  }

  try {
    // 1. Ambil nama untuk audit log sebelum data dihapus
    const dosen: any = await prisma.tmst_dosen.findUnique({ where: { nik } })
    const karyawan: any = !dosen ? await prisma.tmst_karyawan.findUnique({ where: { nik } }) : null
    const targetName = dosen?.nama_dosen || karyawan?.nama || nik
    const targetType = dosen ? 'DOSEN' : 'KARYAWAN'

    // 2. Cleanup seluruh data relasi child/transaksional yang memiliki kolom NIK
    await prisma.$executeRaw`DELETE FROM riwayat_pendidikan WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM riwayat_pendidikan_dosen WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM riwayat_jabatan WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM riwayat_mutasi WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM riwayat_pelatihan WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM riwayat_pengangkatan WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM riwayat_keluarga WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM tmst_pajak WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM tmst_askes WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM tmst_jafung WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM tmst_pangkat WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM tmst_sertifikasi WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM tmst_skpns WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM riwayat_bkd_dosen WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM riwayat_penelitian_dosen WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM riwayat_pengabdian_dosen WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM riwayat_publikasi_dosen WHERE nik = ${nik}`
    await prisma.$executeRaw`DELETE FROM survei_tendik WHERE nik = ${nik}`

    // 3. Hapus entitas master utama
    if (dosen) {
      await prisma.tmst_dosen.delete({ where: { nik } })
      await logActivity(event, 'DELETE_DOSEN', nik, `Menghapus data Dosen: ${targetName}`)
    } else if (karyawan) {
      await prisma.tmst_karyawan.delete({ where: { nik } })
      await logActivity(event, 'DELETE_KARYAWAN', nik, `Menghapus data Karyawan: ${targetName}`)
    } else {
      // Fallback jika tidak ditemukan di tmst_dosen maupun tmst_karyawan
      await prisma.$executeRaw`DELETE FROM tmst_dosen WHERE nik = ${nik}`
      await prisma.$executeRaw`DELETE FROM tmst_karyawan WHERE nik = ${nik}`
    }

    return { 
      success: true, 
      message: `Data pegawai (${targetType}: ${targetName}) dan seluruh riwayatnya berhasil dihapus permanen.` 
    }
  } catch (error: any) {
    console.error('Delete error for NIK:', nik, error)
    return { 
      success: false, 
      message: error?.message || 'Gagal menghapus data pegawai. Silakan periksa log server.' 
    }
  }
})
