// server/utils/sister.ts
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'

export interface SisterAuthConfig {
  baseUrl: string
  idPengguna: string
  username: string
  password: string
}

export interface SisterSdmItem {
  id_sdm: string
  nama_sdm: string
  nidn: string | null
  nuptk: string | null
  nip: string | null
  nama_status_aktif: string
  nama_status_pegawai: string
  jenis_sdm: string
  waktu_data_update?: string
}

export interface SisterPendidikanItem {
  id: string
  jenjang_pendidikan: string
  gelar_akademik?: string | null
  bidang_studi?: string | null
  nama_perguruan_tinggi?: string | null
  tahun_lulus?: string | number | null
  jenis_ajuan?: string | null
}

export interface SisterJafungItem {
  id: string
  jabatan_fungsional: string
  sk?: string | null
  tanggal_mulai?: string | null
  id_stat_pegawai?: string | null
  nm_stat_pegawai?: string | null
}

export interface SisterPangkatItem {
  id: string
  pangkat_golongan: string
  sk?: string | null
  tanggal_mulai?: string | null
}

export interface SisterSertifikasiItem {
  id: string
  jenis_sertifikasi: string
  bidang_studi?: string | null
  sk_sertifikasi?: string | null
  tahun_sertifikasi?: string | number | null
  nomor_registrasi?: string | null
}

export interface SisterPenelitianItem {
  id: string
  judul: string
  lama_kegiatan?: string | number | null
  tahun_pelaksanaan?: string | number | null
  bidang_keilmuan?: string | null
}

export interface SisterPengabdianItem {
  id: string
  judul: string
  lama_kegiatan?: string | number | null
  tahun_pelaksanaan?: string | number | null
  bidang_keilmuan?: string | null
}

export interface SisterPublikasiItem {
  id: string
  judul: string
  quartile?: string | null
  jenis_publikasi?: string | null
  tanggal?: string | null
  kategori_kegiatan?: string | null
  bidang_keilmuan?: string | null
}

export interface SisterPenugasanItem {
  id: string
  status_kepegawaian?: string | null
  ikatan_kerja?: string | null
  jenjang_pendidikan?: string | null
  unit_kerja?: string | null
  perguruan_tinggi?: string | null
  tanggal_mulai?: string | null
  apakah_penugasan_homebase?: string | null
}

class SisterService {
  private token: string | null = null
  private tokenExpiry: number = 0
  private sdmCache: SisterSdmItem[] | null = null
  private sdmCacheExpiry: number = 0

  private getConfig(): SisterAuthConfig {
    const config = useRuntimeConfig()
    return {
      baseUrl: (config.sisterBaseUrl as string) || process.env.SISTER_BASE_URL || 'https://sister-api.kemdiktisaintek.go.id/ws.php/1.0',
      idPengguna: (config.sisterIdPengguna as string) || process.env.SISTER_ID_PENGGUNA || '2c8e2e55-2cfd-4b08-9466-09fe18d8f236',
      username: (config.sisterUsername as string) || process.env.SISTER_USERNAME || '',
      password: (config.sisterPassword as string) || process.env.SISTER_PASSWORD || ''
    }
  }

  // Request HTTP murni dengan Node https untuk kehandalan SSL & header
  private httpRequest<T>(pathUrl: string, method = 'GET', token?: string, body?: any): Promise<T> {
    const { baseUrl } = this.getConfig()
    return new Promise((resolve, reject) => {
      const url = new URL(`${baseUrl}${pathUrl.startsWith('/') ? pathUrl : '/' + pathUrl}`)
      const headers: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)',
        Accept: 'application/json'
      }

      if (token) {
        headers.Authorization = `Bearer ${token}`
      }

      let payloadString = ''
      if (body) {
        payloadString = typeof body === 'string' ? body : JSON.stringify(body)
        headers['Content-Type'] = 'application/json'
        headers['Content-Length'] = String(Buffer.byteLength(payloadString))
      }

      const req = https.request(
        {
          hostname: url.hostname,
          port: url.port ? Number(url.port) : 443,
          path: url.pathname + url.search,
          method,
          headers,
          timeout: 20000,
          rejectUnauthorized: false
        },
        (res) => {
          const chunks: Buffer[] = []
          res.on('data', (c) => chunks.push(Buffer.from(c)))
          res.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf-8')
            if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
              try {
                const parsedError = JSON.parse(raw)
                return reject(createError({ statusCode: res.statusCode, statusMessage: parsedError.message || parsedError.detail || raw }))
              } catch {
                return reject(createError({ statusCode: res.statusCode, statusMessage: raw.slice(0, 200) }))
              }
            }
            try {
              resolve(JSON.parse(raw) as T)
            } catch (err: any) {
              reject(createError({ statusCode: 500, statusMessage: `Format JSON respon SISTER tidak valid: ${err.message}` }))
            }
          })
        }
      )

      req.on('timeout', () => {
        req.destroy(createError({ statusCode: 504, statusMessage: 'Timeout menghubungi server SISTER Kemdiktisaintek' }))
      })
      req.on('error', (err) => reject(err))

      if (payloadString) {
        req.write(payloadString)
      }
      req.end()
    })
  }

  async getAuthToken(forceRefresh = false): Promise<string> {
    const now = Date.now()
    if (!forceRefresh && this.token && this.tokenExpiry > now) {
      return this.token
    }

    const { idPengguna, username, password } = this.getConfig()
    if (!idPengguna || !username || !password) {
      throw createError({ statusCode: 400, statusMessage: 'Kredensial SISTER API belum dikonfigurasi di environment.' })
    }

    const res = await this.httpRequest<{ token: string; role: string }>('/authorize', 'POST', undefined, {
      id_pengguna: idPengguna,
      username,
      password
    })

    if (!res?.token) {
      throw createError({ statusCode: 401, statusMessage: 'Gagal memperoleh token dari SISTER DIKTI.' })
    }

    this.token = res.token
    this.tokenExpiry = now + 50 * 60 * 1000 // Cache 50 menit
    return this.token
  }

  async request<T>(endpoint: string, method = 'GET', body?: any): Promise<T> {
    const token = await this.getAuthToken()
    try {
      return await this.httpRequest<T>(endpoint, method, token, body)
    } catch (err: any) {
      if (err?.statusCode === 401) {
        const freshToken = await this.getAuthToken(true)
        return await this.httpRequest<T>(endpoint, method, freshToken, body)
      }
      throw err
    }
  }

  async testConnection(): Promise<{ success: boolean; message: string; latencyMs: number; role?: string }> {
    const start = Date.now()
    try {
      const token = await this.getAuthToken(true)
      const latencyMs = Date.now() - start
      return {
        success: true,
        message: 'Koneksi ke SISTER DIKTI WS 1.0 berhasil terverifikasi.',
        latencyMs
      }
    } catch (err: any) {
      return {
        success: false,
        message: err?.statusMessage || err?.message || 'Koneksi SISTER gagal',
        latencyMs: Date.now() - start
      }
    }
  }

  // Tarik daftar semua SDM Dosen Unikarta dari SISTER (dengan fallback disk cache .data)
  async getDaftarSdm(forceRefresh = false): Promise<SisterSdmItem[]> {
    const now = Date.now()
    if (!forceRefresh && this.sdmCache && this.sdmCacheExpiry > now) {
      return this.sdmCache
    }

    // Coba baca dari file cache lokal .data/sister-sdm-penugasan.json jika ada
    const cacheFilePath = path.resolve(process.cwd(), '.data', 'sister-sdm-penugasan.json')
    if (!forceRefresh && fs.existsSync(cacheFilePath)) {
      try {
        const raw = fs.readFileSync(cacheFilePath, 'utf-8')
        const parsed = JSON.parse(raw) as SisterSdmItem[]
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.sdmCache = parsed
          this.sdmCacheExpiry = now + 60 * 60 * 1000 // 1 jam
          return this.sdmCache
        }
      } catch {
        // Fallback ke live API
      }
    }

    try {
      const list = await this.request<SisterSdmItem[]>('/referensi/sdm', 'GET')
      const sdmList = Array.isArray(list) ? list : []
      if (sdmList.length > 0) {
        this.sdmCache = sdmList
        this.sdmCacheExpiry = now + 60 * 60 * 1000
        try {
          const dir = path.dirname(cacheFilePath)
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
          fs.writeFileSync(cacheFilePath, JSON.stringify(sdmList, null, 2), 'utf-8')
        } catch {
          // Non-fatal
        }
      }
      return this.sdmCache || []
    } catch (err) {
      // Jika live API gagal tapi cache file ada, gunakan cache file
      if (fs.existsSync(cacheFilePath)) {
        try {
          const raw = fs.readFileSync(cacheFilePath, 'utf-8')
          const parsed = JSON.parse(raw) as SisterSdmItem[]
          if (Array.isArray(parsed) && parsed.length > 0) {
            this.sdmCache = parsed
            return this.sdmCache
          }
        } catch {}
      }
      throw err
    }
  }

  // Cari ID SDM (UUID) SISTER berdasarkan NIDN, NUPTK, atau Nama Dosen
  async resolveIdSdm(identifier: string, namaDosen?: string): Promise<SisterSdmItem | null> {
    const all = await this.getDaftarSdm()
    if (identifier) {
      const clean = identifier.trim()
      const found = all.find((s) => (s.nidn && s.nidn.trim() === clean) || (s.nuptk && s.nuptk.trim() === clean))
      if (found) return found
    }

    if (namaDosen) {
      // Normalisasi nama (hapus gelar)
      const cleanName = namaDosen
        .toLowerCase()
        .replace(/dr\.|prof\.|s\.pd|m\.pd|s\.e\.|m\.si|s\.t\.|m\.t\.|s\.h\.|m\.h\.|s\.sos|m\.ap/g, '')
        .replace(/[^a-z0-9]/g, ' ')
        .trim()
      
      const foundByName = all.find((s) => {
        const sdmName = s.nama_sdm.toLowerCase().replace(/[^a-z0-9]/g, ' ').trim()
        return sdmName.includes(cleanName) || cleanName.includes(sdmName)
      })
      if (foundByName) return foundByName
    }

    return null
  }

  // Endpoints data dosen SISTER
  async getPendidikan(idSdm: string): Promise<SisterPendidikanItem[]> {
    const res = await this.request<SisterPendidikanItem[]>(`/pendidikan_formal?id_sdm=${idSdm}`, 'GET')
    return Array.isArray(res) ? res : []
  }

  async getJabatanFungsional(idSdm: string): Promise<SisterJafungItem[]> {
    const res = await this.request<SisterJafungItem[]>(`/jabatan_fungsional?id_sdm=${idSdm}`, 'GET')
    return Array.isArray(res) ? res : []
  }

  async getKepangkatan(idSdm: string): Promise<SisterPangkatItem[]> {
    const res = await this.request<SisterPangkatItem[]>(`/kepangkatan?id_sdm=${idSdm}`, 'GET')
    return Array.isArray(res) ? res : []
  }

  async getSertifikasi(idSdm: string): Promise<SisterSertifikasiItem[]> {
    const res = await this.request<SisterSertifikasiItem[]>(`/sertifikasi_dosen?id_sdm=${idSdm}`, 'GET')
    return Array.isArray(res) ? res : []
  }

  async getPenelitian(idSdm: string): Promise<SisterPenelitianItem[]> {
    const res = await this.request<SisterPenelitianItem[]>(`/penelitian?id_sdm=${idSdm}`, 'GET')
    return Array.isArray(res) ? res : []
  }

  async getPengabdian(idSdm: string): Promise<SisterPengabdianItem[]> {
    const res = await this.request<SisterPengabdianItem[]>(`/pengabdian?id_sdm=${idSdm}`, 'GET')
    return Array.isArray(res) ? res : []
  }

  async getPublikasi(idSdm: string): Promise<SisterPublikasiItem[]> {
    const res = await this.request<SisterPublikasiItem[]>(`/publikasi?id_sdm=${idSdm}`, 'GET')
    return Array.isArray(res) ? res : []
  }

  async getPenugasan(idSdm: string): Promise<SisterPenugasanItem[]> {
    const res = await this.request<SisterPenugasanItem[]>(`/penugasan?id_sdm=${idSdm}`, 'GET')
    return Array.isArray(res) ? res : []
  }

  // Endpoints Data Pokok Pribadi SISTER
  async getDataPribadiProfil(idSdm: string): Promise<{ nama?: string; jenis_kelamin?: string; tempat_lahir?: string; tanggal_lahir?: string } | null> {
    try {
      return await this.request<{ nama?: string; jenis_kelamin?: string; tempat_lahir?: string; tanggal_lahir?: string }>(`/data_pribadi/profil/${idSdm}`, 'GET')
    } catch {
      return null
    }
  }

  async getDataPribadiKependudukan(idSdm: string): Promise<{ nik?: string; agama?: string; kewarganegaraan?: string } | null> {
    try {
      return await this.request<{ nik?: string; agama?: string; kewarganegaraan?: string }>(`/data_pribadi/kependudukan/${idSdm}`, 'GET')
    } catch {
      return null
    }
  }

  async getDataPribadiAlamat(idSdm: string): Promise<{ alamat?: string; rt?: number; rw?: number; kelurahan?: string; kota_kabupaten?: string; telepon_hp?: string } | null> {
    try {
      return await this.request<{ alamat?: string; rt?: number; rw?: number; kelurahan?: string; kota_kabupaten?: string; telepon_hp?: string }>(`/data_pribadi/alamat/${idSdm}`, 'GET')
    } catch {
      return null
    }
  }

  async getDataPribadiKeluarga(idSdm: string): Promise<{ nama_pasangan?: string; status_kawin?: string } | null> {
    try {
      return await this.request<{ nama_pasangan?: string; status_kawin?: string }>(`/data_pribadi/keluarga/${idSdm}`, 'GET')
    } catch {
      return null
    }
  }

  // Endpoints Layanan BKD (Beban Kerja Dosen) SISTER
  async getLaporanBkd(idSdm: string): Promise<any[]> {
    try {
      const res = await this.request<any[]>(`/bkd/laporan_akhir_bkd?id_sdm=${idSdm}`, 'GET')
      return Array.isArray(res) ? res : []
    } catch {
      return []
    }
  }

  // Helper pemetaan referensi lokal
  mapJafungToLocalId(jafungName: string): string {
    const val = (jafungName || '').toUpperCase()
    if (val.includes('GURU BESAR') || val.includes('PROFESOR')) return '4'
    if (val.includes('LEKTOR KEPALA')) return '3'
    if (val.includes('LEKTOR')) return '2'
    if (val.includes('ASISTEN AHLI')) return '1'
    return '1'
  }

  mapPendidikanToLocalId(jenjang: string): string {
    const val = (jenjang || '').toUpperCase().trim()
    if (val.includes('S3') || val.includes('DOKTOR')) return '6'
    if (val.includes('S2') || val.includes('MAGISTER')) return '5'
    if (val.includes('S1') || val.includes('SARJANA')) return '4'
    if (val.includes('D4')) return '14'
    if (val.includes('D3')) return '13'
    if (val.includes('PROFESI')) return '21'
    return '4'
  }

  mapJenjangToKode(jenjang: string): number {
    return Number(this.mapPendidikanToLocalId(jenjang)) || 4
  }
}

export const sisterService = new SisterService()
