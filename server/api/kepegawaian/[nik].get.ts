import { defineEventHandler, getRouterParam, createError } from 'h3'
import { PrismaClient } from '@prisma/client'
import { requireAuth, requireSelfOrAdmin } from '../../utils/auth'

const prisma = new PrismaClient()

export default defineEventHandler(async (event) => {
  try {
    const nik = getRouterParam(event, 'nik')
    if (!nik) throw new Error('NIK is required')

    requireSelfOrAdmin(event, nik)

    let data: any = null
    
    // Check in tmst_karyawan (Tendik)
    const karyawan = await prisma.tmst_karyawan.findUnique({
      where: { nik }
    })
    console.log('Karyawan Data from DB for NIK:', nik, karyawan)

    if (karyawan) {
      // Manual fetch for Tendik to avoid include errors
      const [jabatanRaw, pendidikan, pelatihan, keluarga, pengangkatan, pajak, askes, pangkat, sertifikasi] = await Promise.all([
        prisma.$queryRaw`
          SELECT rj.*, tj.nama_jabatan, tb.nama_biro 
          FROM riwayat_jabatan rj 
          LEFT JOIN tref_jabatan tj ON rj.id_jabatan = tj.id_jabatan 
          LEFT JOIN tmst_biro tb ON rj.id_biro = tb.id_biro 
          WHERE rj.nik = ${nik}
          ORDER BY rj.id DESC
        `,
        prisma.riwayat_pendidikan.findMany({ where: { nik } }),
        prisma.riwayat_pelatihan.findMany({ where: { nik } }),
        prisma.riwayat_keluarga.findMany({ where: { nik } }),
        prisma.riwayat_pengangkatan.findMany({ where: { nik } }),
        prisma.tmst_pajak.findMany({ where: { nik } }),
        prisma.tmst_askes.findMany({ where: { nik } }),
        prisma.tmst_pangkat.findMany({ where: { nik } }),
        prisma.tmst_sertifikasi.findMany({ where: { nik } })
      ])

      const jabatan: any = jabatanRaw
      data = { 
        ...karyawan, 
        type: 'tendik',
        unit: jabatan[0]?.nama_biro || 'Kantor Pusat',
        riwayat_jabatan: jabatan,
        riwayat_pendidikan: pendidikan,
        riwayat_pelatihan: pelatihan,
        riwayat_keluarga: keluarga,
        riwayat_pengangkatan: pengangkatan,
        tmst_pajak: pajak,
        tmst_askes: askes,
        riwayat_pangkat: pangkat,
        riwayat_sertifikasi: sertifikasi
      }
    } else {
      // Check in tmst_dosen using Raw SQL
      const dosenRes: any[] = await prisma.$queryRaw`
        SELECT d.*, ps.nama_program_studi as unit 
        FROM tmst_dosen d
        LEFT JOIN mst_program_studi ps ON d.kode_program_studi = ps.kode_program_studi
        WHERE d.nik = ${nik}
      `
      const dosen = dosenRes[0] || null

      if (dosen) {
        // Manually fetch related data
        const [
          jabatanRaw,
          pendidikan,
          pelatihan,
          keluarga,
          pengangkatan,
          pajak,
          askes,
          jafung,
          pangkat,
          sertifikasi,
          penelitian,
          pengabdian,
          publikasi,
          bkd,
          pendidikanDosenRaw
        ] = await Promise.all([
          prisma.$queryRaw`
            SELECT rj.*, tj.nama_jabatan, tb.nama_biro 
            FROM riwayat_jabatan rj 
            LEFT JOIN tref_jabatan tj ON rj.id_jabatan = tj.id_jabatan 
            LEFT JOIN tmst_biro tb ON rj.id_biro = tb.id_biro 
            WHERE rj.nik = ${nik}
            ORDER BY rj.id DESC
          `,
          prisma.riwayat_pendidikan.findMany({ where: { nik } }),
          prisma.riwayat_pelatihan.findMany({ where: { nik } }),
          prisma.riwayat_keluarga.findMany({ where: { nik } }),
          prisma.riwayat_pengangkatan.findMany({ where: { nik } }),
          prisma.tmst_pajak.findMany({ where: { nik } }),
          prisma.tmst_askes.findMany({ where: { nik } }),
          // @ts-ignore
          prisma.riwayat_jafung.findMany({ where: { nik } }),
          prisma.tmst_pangkat.findMany({ where: { nik } }),
          prisma.tmst_sertifikasi.findMany({ where: { nik } }),
          prisma.riwayat_penelitian_dosen.findMany({ where: { nik }, orderBy: { id: 'desc' } }),
          prisma.riwayat_pengabdian_dosen.findMany({ where: { nik }, orderBy: { id: 'desc' } }),
          prisma.riwayat_publikasi_dosen.findMany({ where: { nik }, orderBy: { id: 'desc' } }),
          prisma.riwayat_bkd_dosen.findMany({ where: { nik }, orderBy: { id: 'desc' } }),
          prisma.riwayat_pendidikan_dosen.findMany({ where: { nik } })
        ])

        const jabatan: any = jabatanRaw
        const pendidikanDosenList = (pendidikanDosenRaw || []).map((p: any) => ({
          ...p,
          id_pendidikan: Number(p.id_pendidikan) || p.id_pendidikan
        }))
        const mergedPendidikan = pendidikanDosenList.length > 0 ? pendidikanDosenList : pendidikan
        const unitRes: any = await prisma.$queryRaw`
          SELECT 
            COALESCE(
              (SELECT b.nama_biro FROM riwayat_jabatan rj 
               JOIN tmst_biro b ON rj.id_biro = b.id_biro 
               WHERE rj.nik = ${nik} AND (rj.is_aktiv = '1' OR rj.is_aktiv = 'Y' OR rj.is_aktiv IS NULL)
               ORDER BY rj.id DESC LIMIT 1),
              ps.nama_program_studi
            ) as unit,
            ps.nama_program_studi as homebase
          FROM tmst_dosen d
          LEFT JOIN mst_program_studi ps ON d.kode_program_studi = ps.kode_program_studi
          WHERE d.nik = ${nik}
        `
        const unitData = unitRes[0] || {}

        data = {
          ...dosen,
          unit: unitData.unit || dosen.unit || '-',
          homebase: unitData.homebase || '-',
          is_struktural: unitData.unit !== unitData.homebase,
          type: 'dosen',
          nama: dosen.nama_dosen,
          riwayat_jabatan: jabatan,
          riwayat_pendidikan: mergedPendidikan,
          riwayat_pelatihan: pelatihan,
          riwayat_keluarga: keluarga,
          riwayat_pengangkatan: pengangkatan,
          tmst_pajak: pajak,
          tmst_askes: askes,
          riwayat_jafung: jafung,
          riwayat_pangkat: pangkat,
          riwayat_sertifikasi: sertifikasi,
          riwayat_penelitian: penelitian,
          riwayat_pengabdian: pengabdian,
          riwayat_publikasi: publikasi,
          riwayat_bkd: bkd
        }
      }
    }

    if (!data) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Karyawan/Dosen not found',
      })
    }

    // --- Role-Based Security Check for Prodi ---
    const session = useServerSession(event)
    if (session && session.role === 'prodi' && session.unit) {
      const u = session.unit.trim()
      
      if (data.type === 'dosen') {
        const dUnit = (data.kode_program_studi || '').trim()
        // Check if it's the same prodi OR if the prodi belongs to the faculty
        const isValid: any[] = await prisma.$queryRawUnsafe(`
          SELECT 1 FROM mst_program_studi 
          WHERE (kode_program_studi = '${dUnit}' AND (kode_program_studi = '${u}' OR kode_fakultas = '${u}'))
        `)
        
        if (isValid.length === 0) {
          throw createError({ statusCode: 403, statusMessage: 'Forbidden: Unit mismatch (Dosen)' })
        }
      } else {
        // For Tendik, check latest biro ID
        const check: any = await prisma.$queryRawUnsafe(`
          SELECT id_biro FROM riwayat_jabatan WHERE nik = '${nik}' ORDER BY id DESC LIMIT 1
        `)
        const userBiro = (check[0]?.id_biro || '').trim()
        if (userBiro !== u) {
          throw createError({ statusCode: 403, statusMessage: 'Forbidden: Unit mismatch (Tendik)' })
        }
      }
    }

    return {
      success: true,
      data
    }
  } catch (error: any) {
    return {
      success: false,
      message: error.message
    }
  }
})
