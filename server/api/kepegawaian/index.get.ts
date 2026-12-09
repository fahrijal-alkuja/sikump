import { defineEventHandler, getQuery, createError } from 'h3'
import { prisma } from '../../utils/prisma'
import { requireAuth } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  try {
    const user = requireAuth(event)
    const query = getQuery(event)
    const search = String(query.search || '')
    const ikatan_kerja = String(query.ikatan_kerja || '1')
    const biro_id = String(query.biro_id || '')
    const education = String(query.education || '')
    const jafung = String(query.jafung || '')
    const status = String(query.status || '')

    const isProdi = user.role === 'prodi'
    const userUnit = user.unit || ''

    const params: any[] = []
    let employees: any[] = []

    if (ikatan_kerja === '1') {
      // --- DOSEN LOGIC ---
      let subProdiCodes: string[] = []
      if (isProdi && userUnit) {
        const pList: any[] = await prisma.$queryRawUnsafe(`
          SELECT kode_program_studi FROM mst_program_studi 
          WHERE kode_program_studi = ? OR kode_fakultas = ?
        `, userUnit.trim(), userUnit.trim())
        subProdiCodes = pList.map(p => p.kode_program_studi)
        
        if (subProdiCodes.length === 0) return { success: true, data: [] }
      }

      let sql = `
        SELECT 
          d.nik, d.nidn, d.nuptk, d.nama_dosen as nama, d.tempat_lahir, 
          DATE_FORMAT(d.tanggal_lahir, '%d-%m-%Y') as tanggal_lahir, 
          d.jenis_kelamin, d.telepon, d.status_aktif,
          d.kode_jenjang_pendidikan as edu_code,
          d.id_sdm_sister, d.sister_sync_status,
          d.last_synced_sister,
          ps.nama_program_studi as homebase,
          COALESCE(
            (SELECT b.nama_biro FROM riwayat_jabatan rj 
             JOIN tmst_biro b ON rj.id_biro = b.id_biro 
             WHERE rj.nik = d.nik AND (rj.is_aktiv = '1' OR rj.is_aktiv = 'Y' OR rj.is_aktiv IS NULL)
             ORDER BY rj.id DESC LIMIT 1),
            ps.nama_program_studi
          ) as unit,
          (SELECT tj.id_jafung FROM tmst_jafung tj WHERE tj.nik = d.nik ORDER BY tj.id DESC LIMIT 1) as current_jafung,
          (
            COALESCE((CASE WHEN d.upload_ktp != '' AND d.upload_ktp IS NOT NULL THEN 1 ELSE 0 END), 0) +
            COALESCE((CASE WHEN EXISTS(SELECT 1 FROM riwayat_pendidikan rp WHERE rp.nik = d.nik AND rp.upload_ijazah != '') THEN 1 ELSE 0 END), 0) +
            COALESCE((CASE WHEN EXISTS(SELECT 1 FROM riwayat_jabatan rj WHERE rj.nik = d.nik AND rj.upload_sk != '') THEN 1 ELSE 0 END), 0) +
            COALESCE((CASE WHEN EXISTS(SELECT 1 FROM riwayat_keluarga rk WHERE rk.nik = d.nik AND rk.upload_kk != '') THEN 1 ELSE 0 END), 0) +
            COALESCE((CASE WHEN EXISTS(SELECT 1 FROM tmst_pajak tp WHERE tp.nik = d.nik AND tp.upload_npwp != '') THEN 1 ELSE 0 END), 0) +
            COALESCE((CASE WHEN EXISTS(SELECT 1 FROM tmst_askes ta WHERE ta.nik = d.nik AND ta.upload_askes != '') THEN 1 ELSE 0 END), 0) +
            COALESCE((CASE WHEN EXISTS(SELECT 1 FROM tmst_jafung tj WHERE tj.nik = d.nik AND tj.file_upload != '') THEN 1 ELSE 0 END), 0)
          ) as docs_count
        FROM tmst_dosen d 
        LEFT JOIN mst_program_studi ps ON d.kode_program_studi = ps.kode_program_studi
        WHERE d.nik NOT LIKE '0000%'
      `
      
      if (subProdiCodes.length > 0) {
        sql += ` AND (d.kode_program_studi IN (${subProdiCodes.map(() => '?').join(',')}) OR d.nik IN (SELECT nik FROM riwayat_jabatan WHERE id_biro IN (${subProdiCodes.map(() => '?').join(',')})))`
        params.push(...subProdiCodes, ...subProdiCodes)
      } else if (biro_id) {
        sql += ` AND (d.kode_program_studi = ? OR d.nik IN (SELECT nik FROM riwayat_jabatan WHERE id_biro = ? AND (is_aktiv = '1' OR is_aktiv = 'Y' OR is_aktiv IS NULL)))`
        params.push(biro_id, biro_id)
      }

      if (education) {
        sql += ` AND d.kode_jenjang_pendidikan = ?`
        params.push(education)
      }

      if (status === '1') {
        sql += ` AND (d.status_aktif = '1' OR d.status_aktif IS NULL OR d.status_aktif = '')`
      } else if (status) {
        sql += ` AND d.status_aktif = ?`
        params.push(status)
      }

      if (search) {
        sql += ` AND (d.nama_dosen LIKE ? OR d.nik LIKE ?)`
        params.push(`%${search}%`, `%${search}%`)
      }
      
      if (jafung) {
        sql = `SELECT * FROM (${sql}) as base WHERE current_jafung = ?`
        params.push(jafung)
      }

      sql += ` ORDER BY nama ASC LIMIT 500`
      const data: any[] = await prisma.$queryRawUnsafe(sql, ...params)
      employees = data.map(d => {
        const docCount = Number(d.docs_count || 0)
        let eduLabel = 'Lainnya'
        const rawEdu = String(d.edu_code || '')
        if (rawEdu === '1' || rawEdu === '6') eduLabel = 'S3'
        else if (rawEdu === '5') eduLabel = 'S2'
        else if (rawEdu === '4') eduLabel = 'S1'

        return { 
          ...d, 
          docs_count: docCount,
          nidn: d.nidn || null,
          nuptk: d.nuptk || '-', 
          ikatan_kerja: 'Dosen',
          is_struktural: d.unit !== d.homebase,
          pendidikan_terakhir: eduLabel,
          data_quality: Math.round((docCount / 7) * 100),
          is_sister_linked: Boolean(d.id_sdm_sister && d.id_sdm_sister.includes('-')),
          sister_sync_status: d.sister_sync_status || (d.id_sdm_sister ? 'synced' : 'unlinked')
        }
      })

    } else {
      // --- TENDIK LOGIC ---
      let sql = `
        SELECT 
          k.nik, k.nama, k.tempat_lahir, 
          DATE_FORMAT(k.tanggal_lahir, '%d-%m-%Y') as tanggal_lahir,
          DATE_FORMAT(k.tanggal_lahir, '%Y-%m-%d') as tanggal_lahir_iso,
          k.jenis_kelamin, k.telepon, k.status_aktif,
          k.ikatan_kerja as ikatan_kerja_raw,
          (SELECT id_pendidikan FROM riwayat_pendidikan rp WHERE rp.nik = k.nik ORDER BY id_pendidikan DESC LIMIT 1) as edu_code,
          (SELECT rj.id_biro FROM riwayat_jabatan rj WHERE rj.nik = k.nik ORDER BY rj.id DESC LIMIT 1) as id_biro,
          (SELECT b.nama_biro 
           FROM riwayat_jabatan rj 
           JOIN tmst_biro b ON rj.id_biro = b.id_biro 
           WHERE rj.nik = k.nik 
           ORDER BY rj.id DESC 
           LIMIT 1) as unit,
          (SELECT rj.ikatan_kerja FROM riwayat_jabatan rj WHERE rj.nik = k.nik AND rj.ikatan_kerja IS NOT NULL AND rj.ikatan_kerja != '' ORDER BY rj.id DESC LIMIT 1) as rj_ikatan_kerja,
          (SELECT DATE_FORMAT(rj.tanggal_keluar, '%Y-%m-%d') FROM riwayat_jabatan rj WHERE rj.nik = k.nik AND rj.tanggal_keluar IS NOT NULL ORDER BY rj.id DESC LIMIT 1) as tanggal_akhir_kontrak,
          COALESCE(
            (SELECT rp.tmt FROM riwayat_pengangkatan rp WHERE rp.nik = k.nik AND rp.tmt IS NOT NULL AND rp.tmt != '' ORDER BY rp.id ASC LIMIT 1),
            (SELECT rj.tmt FROM riwayat_jabatan rj WHERE rj.nik = k.nik AND rj.tmt IS NOT NULL AND rj.tmt != '' ORDER BY rj.id ASC LIMIT 1)
          ) as tmt_awal,
          (CASE WHEN k.upload_ktp != '' AND k.upload_ktp IS NOT NULL THEN 1 ELSE 0 END) as has_ktp,
          (CASE WHEN EXISTS(SELECT 1 FROM riwayat_keluarga rk WHERE rk.nik = k.nik AND rk.upload_kk != '' AND rk.upload_kk IS NOT NULL) THEN 1 ELSE 0 END) as has_kk,
          (CASE WHEN EXISTS(SELECT 1 FROM riwayat_pendidikan rp WHERE rp.nik = k.nik AND rp.upload_ijazah != '' AND rp.upload_ijazah IS NOT NULL) THEN 1 ELSE 0 END) as has_ijazah,
          (CASE WHEN EXISTS(SELECT 1 FROM tmst_pajak tp WHERE tp.nik = k.nik AND tp.upload_npwp != '' AND tp.upload_npwp IS NOT NULL) THEN 1 ELSE 0 END) as has_npwp,
          (CASE WHEN EXISTS(SELECT 1 FROM riwayat_pengangkatan rpk WHERE rpk.nik = k.nik AND rpk.upload_sk != '' AND rpk.upload_sk IS NOT NULL)
                OR EXISTS(SELECT 1 FROM riwayat_jabatan rj WHERE rj.nik = k.nik AND rj.upload_sk != '' AND rj.upload_sk IS NOT NULL) THEN 1 ELSE 0 END) as has_sk,
          (SELECT u.id FROM users u WHERE u.username = k.nik LIMIT 1) as user_id,
          (SELECT u.active FROM users u WHERE u.username = k.nik LIMIT 1) as user_active,
          (SELECT u.last_login FROM users u WHERE u.username = k.nik LIMIT 1) as user_last_login
        FROM tmst_karyawan k
        WHERE k.nik NOT LIKE '0000%'
      `
      
      const tParams: any[] = []
      if (isProdi && userUnit) {
        sql += ` AND k.nik IN (SELECT TRIM(rj.nik) FROM riwayat_jabatan rj WHERE TRIM(rj.id_biro) = ?)`
        tParams.push(userUnit.trim())
      } else if (biro_id) {
        sql += ` AND (SELECT TRIM(rj.id_biro) FROM riwayat_jabatan rj WHERE rj.nik = k.nik ORDER BY rj.id DESC LIMIT 1) = ?`
        tParams.push(biro_id.trim())
      }

      if (education) {
        sql += ` AND EXISTS (SELECT 1 FROM riwayat_pendidikan rp WHERE rp.nik = k.nik AND rp.id_pendidikan = ?)`
        tParams.push(education)
      }

      if (status === '1') {
        sql += ` AND (k.status_aktif = '1' OR k.status_aktif IS NULL OR k.status_aktif = '')`
      } else if (status) {
        sql += ` AND k.status_aktif = ?`
        tParams.push(status)
      }

      if (search) {
        sql += ` AND (k.nama LIKE ? OR k.nik LIKE ?)`
        tParams.push(`%${search}%`, `%${search}%`)
      }

      sql += ` ORDER BY k.nama ASC LIMIT 500`
      const data: any[] = await prisma.$queryRawUnsafe(sql, ...tParams)

      const eduMap: Record<string, string> = {
        '1': 'SD', '2': 'SMP', '3': 'SMA', '4': 'S1', '5': 'S2', '6': 'S3',
        '8': 'MI', '9': 'MTs', '10': 'MA', '11': 'D1', '12': 'D2', '13': 'D3', '14': 'D4', '21': 'Profesi'
      }

      const parseFlexibleDate = (raw?: string | null): Date | null => {
        if (!raw) return null
        const s = String(raw).trim()
        if (!s || s === '0000-00-00') return null
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
          const d = new Date(s.slice(0, 10))
          return isNaN(d.getTime()) ? null : d
        }
        const m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})$/)
        if (m) {
          const d = new Date(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`)
          return isNaN(d.getTime()) ? null : d
        }
        if (/^\d{4}$/.test(s)) {
          return new Date(`${s}-01-01`)
        }
        return null
      }

      const now = new Date()

      employees = data.map(k => {
        const hasKtp = Number(k.has_ktp || 0) === 1
        const hasKk = Number(k.has_kk || 0) === 1
        const hasIjazah = Number(k.has_ijazah || 0) === 1
        const hasNpwp = Number(k.has_npwp || 0) === 1
        const hasSk = Number(k.has_sk || 0) === 1

        const missingDocs: string[] = []
        if (!hasKtp) missingDocs.push('KTP')
        if (!hasKk) missingDocs.push('KK')
        if (!hasIjazah) missingDocs.push('Ijazah')
        if (!hasNpwp) missingDocs.push('NPWP')
        if (!hasSk) missingDocs.push('SK Pengangkatan')

        const wajibCount = 5 - missingDocs.length

        const ikCode = String(k.ikatan_kerja_raw || k.rj_ikatan_kerja || '1').trim()
        const ikLabel = ikCode === '2' ? 'Tendik Kontrak' : ikCode === '3' ? 'Pegawai Luar Biasa' : 'Tendik Tetap'

        // Masa Kerja dari TMT Awal
        const tmtDate = parseFlexibleDate(k.tmt_awal)
        let masaKerjaTahun: number | null = null
        let masaKerjaLabel = '-'
        if (tmtDate && tmtDate <= now) {
          const totalMonths = (now.getFullYear() - tmtDate.getFullYear()) * 12 + (now.getMonth() - tmtDate.getMonth())
          const yrs = Math.floor(totalMonths / 12)
          const mos = totalMonths % 12
          masaKerjaTahun = yrs
          masaKerjaLabel = yrs > 0 ? `${yrs} thn ${mos} bln` : `${mos} bln`
        }

        // Estimasi Pensiun (Usia 58 tahun)
        const birthDate = parseFlexibleDate(k.tanggal_lahir_iso)
        let pensiunYear: number | null = null
        let yearsToRetirement: number | null = null
        let isNearRetirement = false
        if (birthDate) {
          const retireDate = new Date(birthDate)
          retireDate.setFullYear(retireDate.getFullYear() + 58)
          pensiunYear = retireDate.getFullYear()
          yearsToRetirement = Math.ceil((retireDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24 * 365.25))
          isNearRetirement = yearsToRetirement <= 2
        }

        // Peringatan Kontrak (khusus ikatan_kerja = '2')
        let daysToContractEnd: number | null = null
        let contractAlert: 'expired' | 'warning' | null = null
        if (ikCode === '2' && k.tanggal_akhir_kontrak) {
          const endDate = parseFlexibleDate(k.tanggal_akhir_kontrak)
          if (endDate) {
            daysToContractEnd = Math.ceil((endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
            if (daysToContractEnd < 0) contractAlert = 'expired'
            else if (daysToContractEnd <= 60) contractAlert = 'warning'
          }
        }

        const eduLabel = eduMap[String(k.edu_code || '')] || '-'

        return {
          ...k,
          id_biro: k.id_biro || '',
          docs_count: wajibCount,
          docs_total: 5,
          missing_docs: missingDocs,
          unit: k.unit || 'Kantor Pusat',
          nuptk: '-',
          ikatan_kerja: ikLabel,
          ikatan_kerja_code: ikCode,
          pendidikan_terakhir: eduLabel,
          data_quality: Math.round((wajibCount / 5) * 100),
          masa_kerja_tahun: masaKerjaTahun,
          masa_kerja_label: masaKerjaLabel,
          pensiun_year: pensiunYear,
          years_to_retirement: yearsToRetirement,
          is_near_retirement: isNearRetirement,
          tanggal_akhir_kontrak: k.tanggal_akhir_kontrak || null,
          days_to_contract_end: daysToContractEnd,
          contract_alert: contractAlert,
          has_account: Boolean(k.user_id),
          user_active: Number(k.user_active || 0) === 1,
          user_last_login: k.user_last_login ? Number(k.user_last_login) : null
        }
      })
    }

    const safeEmployees = JSON.parse(
      JSON.stringify(employees, (_, v) => (typeof v === 'bigint' ? Number(v) : v))
    )
    return { success: true, data: safeEmployees }
  } catch (error: any) {
    console.error('API Error:', error)
    return { success: false, message: error.message || 'Server Internal Error' }
  }
})
