<script setup lang="ts">
import { ref, computed } from 'vue'

const search = ref('')
const selectedProdi = ref('')
const selectedStatus = ref('')
const selectedEdu = ref('')
const showAddModal = ref(false)
const category = '1' // Fixed to Dosen

// SISTER Integration States
const showSisterModal = ref(false)
const selectedDosen = ref<{ nik: string; name: string } | null>(null)
const bulkSyncing = ref(false)
const bulkSyncStatusText = ref('')
const bulkSyncProgress = ref<{ processed: number; total: number; percent: number } | null>(null)
const { showAlert, askConfirm } = useAlert()

// Status Keaktifan Modal State
const showStatusModal = ref(false)
const statusTargetEmployee = ref<{ nik: string; nama: string; status_aktif: string; type?: string } | null>(null)

const openStatusModal = (emp: any) => {
  statusTargetEmployee.value = {
    nik: emp.nik,
    nama: emp.nama || emp.nama_dosen || emp.nik,
    status_aktif: String(emp.status_aktif || '1'),
    type: 'dosen'
  }
  showStatusModal.value = true
}

const handleStatusSuccess = (msg: string) => {
  showAlert(msg || 'Status keaktifan berhasil diperbarui', 'success')
  refresh()
}

// @ts-ignore
const { data: employeesData, refresh } = await useFetch('/api/kepegawaian', {
  query: { 
    search,
    ikatan_kerja: category 
  }
})

const handleSearch = () => refresh()
const handleSuccess = () => {
  showAddModal.value = false
  refresh()
}

const openSisterDiff = (emp: any) => {
  selectedDosen.value = {
    nik: emp.nik,
    name: emp.nama || emp.nama_dosen || emp.nik
  }
  showSisterModal.value = true
}

const bulkSyncCounts = ref({
  pendidikan: 0,
  jafung: 0,
  pangkat: 0,
  bkd: 0,
  tridharma: 0,
  totalRecords: 0,
  lastDosenName: ''
})

const handleBulkSync = () => {
  askConfirm(
    'Sinkronisasi Portofolio SISTER Massal',
    'Sistem akan mencocokkan identitas seluruh Dosen resmi SISTER Kemdiktisaintek dan menarik portofolio lengkap (Pendidikan, Jafung, Kepangkatan, Tri Dharma, BKD, dan Biodata) ke database lokal secara otomatis. Lanjutkan?',
    async () => {
      bulkSyncing.value = true
      bulkSyncCounts.value = { pendidikan: 0, jafung: 0, pangkat: 0, bkd: 0, tridharma: 0, totalRecords: 0, lastDosenName: '' }
      const initialTotal = sisterStats.value.synced || 128
      bulkSyncProgress.value = { processed: 0, total: initialTotal, percent: 5 }
      bulkSyncStatusText.value = 'Tahap 1/2: Mencocokkan identitas SDM Unikarta dengan server SISTER Dikti...'

      try {
        // Langkah 1: Sinkronisasi Identitas Massal & Pengecekan SDM baru
        const identRes = await $fetch<any>('/api/kepegawaian/sister/bulk-sync', { method: 'POST' })
        if (!identRes.success) throw new Error(identRes.message)

        bulkSyncProgress.value = { processed: 0, total: initialTotal, percent: 10 }
        bulkSyncStatusText.value = 'Tahap 2/2: Memulai penarikan portofolio & riwayat BKD per batch...'

        // Langkah 2: Batch Worker Loop (mode 'all' dengan offset agar pasti 1x per dosen)
        let isDone = false
        let offset = 0
        let totalProcessed = 0
        let totalLecturers = initialTotal
        const batchSize = 10

        while (!isDone) {
          const workerRes = await $fetch<any>('/api/kepegawaian/sister/full-sync-worker', {
            method: 'POST',
            body: { batchSize, offset, mode: 'all' }
          })

          if (!workerRes.success) break

          const batchResults = Array.isArray(workerRes.results) ? workerRes.results : []
          for (const item of batchResults) {
            if (item.status === 'ok' && item.counts) {
              const p = item.counts.pendidikan || 0
              const j = item.counts.jafung || 0
              const pg = item.counts.pangkat || 0
              const bkd = item.counts.bkd || 0
              const td = (item.counts.penelitian || 0) + (item.counts.pengabdian || 0) + (item.counts.publikasi || 0)
              bulkSyncCounts.value.pendidikan += p
              bulkSyncCounts.value.jafung += j
              bulkSyncCounts.value.pangkat += pg
              bulkSyncCounts.value.bkd += bkd
              bulkSyncCounts.value.tridharma += td
              bulkSyncCounts.value.totalRecords += (p + j + pg + bkd + td)
            }
            if (item.name) bulkSyncCounts.value.lastDosenName = item.name
          }

          totalProcessed += workerRes.processed || 0
          offset = workerRes.nextOffset ?? (offset + (workerRes.processed || 0))
          totalLecturers = workerRes.totalLecturers || totalLecturers
          const remaining = workerRes.remaining || 0
          const pct = Math.min(Math.round((totalProcessed / (totalLecturers || 1)) * 100), 99)

          bulkSyncProgress.value = {
            processed: totalProcessed,
            total: totalLecturers,
            percent: Math.max(pct, 12)
          }
          bulkSyncStatusText.value = `Tahap 2/2: Menarik portofolio dosen (${totalProcessed} dari ${totalLecturers} Dosen)...`

          if (workerRes.done || workerRes.processed === 0 || remaining === 0) {
            isDone = true
          }
        }

        bulkSyncProgress.value = { processed: totalLecturers, total: totalLecturers, percent: 100 }
        bulkSyncStatusText.value = 'Sinkronisasi selesai! Memperbarui tabel...'
        showAlert(
          `Sinkronisasi selesai! ${totalProcessed} Dosen SISTER diperbarui (${bulkSyncCounts.value.totalRecords} total data riwayat & portofolio ditarik).`,
          'success'
        )
        await refresh()
      } catch (err: any) {
        showAlert(err?.data?.message || err?.message || 'Gagal menjalankan sinkronisasi massal SISTER', 'error')
      } finally {
        bulkSyncing.value = false
        bulkSyncStatusText.value = ''
        bulkSyncProgress.value = null
      }
    }
  )
}

const employees = computed<any[]>(() => {
  const d = employeesData.value as any
  return d?.success ? d.data : []
})

// Metrics SISTER Integration
const sisterStats = computed(() => {
  const list = employees.value
  const total = list.length
  const synced = list.filter((e) => e.is_sister_linked || (e.id_sdm_sister && String(e.id_sdm_sister).includes('-'))).length
  const unlinked = total - synced
  const aktif = list.filter((e) => !e.status_aktif || e.status_aktif === '1').length
  const nonAktif = total - aktif
  const syncedPercentage = total > 0 ? Math.round((synced / total) * 100) : 0
  return {
    total,
    synced,
    unlinked,
    aktif,
    nonAktif,
    syncedPercentage
  }
})

// Daftar Prodi unik untuk dropdown filter
const prodiOptions = computed(() => {
  const set = new Set<string>()
  for (const e of employees.value) {
    const p = (e.unit || e.homebase || '').trim()
    if (p && p !== '-') set.add(p)
  }
  return Array.from(set).sort()
})

// Filter tab status
const activeSisterFilter = ref<'all' | 'synced' | 'unlinked' | 'active'>('all')

const filteredEmployees = computed(() => {
  return employees.value.filter((e) => {
    const isLinked = Boolean(e.is_sister_linked || (e.id_sdm_sister && String(e.id_sdm_sister).includes('-')))
    if (activeSisterFilter.value === 'synced' && !isLinked) return false
    if (activeSisterFilter.value === 'unlinked' && isLinked) return false
    if (activeSisterFilter.value === 'active' && e.status_aktif && e.status_aktif !== '1') return false

    if (selectedProdi.value && (e.unit || e.homebase || '').trim() !== selectedProdi.value) return false
    if (selectedStatus.value) {
      const st = String(e.status_aktif || '1')
      if (selectedStatus.value === '5') {
        if (st !== '5' && st !== '0') return false
      } else if (st !== selectedStatus.value) {
        return false
      }
    }
    if (selectedEdu.value && String(e.pendidikan_terakhir || '') !== selectedEdu.value) return false
    return true
  })
})

const formatStatusLabel = (code?: string) => {
  if (!code || code === '1') return 'Aktif'
  if (code === '2') return 'Tugas Belajar'
  if (code === '3') return 'Izin Belajar'
  if (code === '4') return 'Cuti'
  return 'Non-Aktif'
}

const resetFilters = () => {
  search.value = ''
  selectedProdi.value = ''
  selectedStatus.value = ''
  selectedEdu.value = ''
  activeSisterFilter.value = 'all'
  refresh()
}

const exportDosenCsv = () => {
  const rows = filteredEmployees.value
  if (rows.length === 0) {
    showAlert('Tidak ada data dosen untuk diekspor', 'error')
    return
  }
  const headers = ['NUPTK', 'NIDN', 'NIK', 'Nama Lengkap', 'Program Studi', 'Pendidikan', 'Status Keaktifan', 'Status SISTER']
  const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const lines = [
    headers.map(esc).join(','),
    ...rows.map((e) => [
      e.nuptk || '-',
      e.nidn || '-',
      e.nik,
      e.nama || e.nama_dosen,
      e.unit || e.homebase || '-',
      e.pendidikan_terakhir || '-',
      formatStatusLabel(e.status_aktif),
      (e.is_sister_linked || (e.id_sdm_sister && String(e.id_sdm_sister).includes('-'))) ? 'Terhubung SISTER' : 'Khusus SIKUMP'
    ].map(esc).join(','))
  ]
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `rekap-dosen-unikarta-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
  showAlert(`Berhasil mengekspor ${rows.length} data dosen ke CSV.`, 'success')
}

const user = useUser()
</script>

<template>
  <div class="kepegawaian-page">
    <div class="page-header">
      <div>
        <h1>Manajemen Data Dosen</h1>
        <p class="subtitle">Kelola informasi akademik dan profil dosen Unikarta</p>
      </div>
      <div class="action-group">
        <button type="button" class="btn-export-csv" @click="exportDosenCsv" title="Ekspor data dosen terfilter ke Excel (CSV)">
          📥 Export CSV
        </button>
        <button 
          type="button"
          class="btn-sister-sync" 
          @click="handleBulkSync" 
          :disabled="bulkSyncing"
          title="Sinkronisasi seluruh data dosen dengan SISTER Kemdiktisaintek"
        >
          <span v-if="bulkSyncing" class="spinner-sm"></span>
          <span v-else>🔄</span>
          <span>{{ bulkSyncing ? 'Memproses SISTER...' : 'Sinkron SISTER Massal' }}</span>
        </button>
        <button type="button" class="btn-primary-lux" @click="showAddModal = true">+ Tambah Dosen Baru</button>
      </div>
    </div>

    <!-- Overlay Loading Sinkronisasi SISTER -->
    <div v-if="bulkSyncing" class="bulk-sync-overlay">
      <div class="bulk-sync-modal glass-card">
        <div class="sync-animation-wrap">
          <div class="sync-pulse-ring"></div>
          <div class="sync-icon-badge">🏛️</div>
        </div>
        <h3 class="sync-modal-title">Sinkronisasi Portofolio SISTER Dikti</h3>
        <p class="sync-status-msg">{{ bulkSyncStatusText || 'Sedang memproses sinkronisasi data...' }}</p>
        <div class="sync-loading-bar">
          <div 
            v-if="bulkSyncProgress" 
            class="sync-loading-determinate" 
            :style="{ width: `${bulkSyncProgress.percent}%` }"
          ></div>
          <div v-else class="sync-loading-indeterminate"></div>
        </div>
        <div v-if="bulkSyncProgress" class="progress-details mb-2">
          <span>Dosen Diproses: <strong>{{ bulkSyncProgress.processed }} / {{ bulkSyncProgress.total }} Dosen</strong></span>
          <span class="progress-pct"><strong>{{ bulkSyncProgress.percent }}%</strong></span>
        </div>
        <div v-if="bulkSyncCounts.lastDosenName" class="sync-last-dosen">
          Terakhir diproses: <strong>{{ bulkSyncCounts.lastDosenName }}</strong>
        </div>
        <div v-if="bulkSyncCounts.totalRecords > 0" class="sync-records-summary">
          <div class="records-header">
            <span>Total Data Portofolio Ditarik</span>
            <strong>{{ bulkSyncCounts.totalRecords }} Data</strong>
          </div>
          <div class="records-grid">
            <span>🎓 Pendidikan: <strong>{{ bulkSyncCounts.pendidikan }}</strong></span>
            <span>📋 Jafung: <strong>{{ bulkSyncCounts.jafung }}</strong></span>
            <span>🎖️ Pangkat: <strong>{{ bulkSyncCounts.pangkat }}</strong></span>
            <span>⚖️ BKD: <strong>{{ bulkSyncCounts.bkd }}</strong></span>
            <span>📚 Tri Dharma: <strong>{{ bulkSyncCounts.tridharma }}</strong></span>
          </div>
        </div>
        <p class="sync-subnotice">Harap jangan menutup halaman selama proses penarikan data berlangsung.</p>
      </div>
    </div>

    <!-- SISTER Integration Stat Cards & Filter -->
    <div class="sister-stats-grid">
      <button
        type="button"
        class="sister-stat-card card-total"
        :class="{ active: activeSisterFilter === 'all' }"
        @click="activeSisterFilter = 'all'"
      >
        <div class="stat-icon-wrapper total-icon">
          <span>👥</span>
        </div>
        <div class="stat-content">
          <div class="stat-label">Total Dosen</div>
          <div class="stat-number">{{ sisterStats.total }}</div>
          <div class="stat-desc">{{ sisterStats.aktif }} Aktif • {{ sisterStats.nonAktif }} Non-Aktif</div>
        </div>
      </button>

      <button
        type="button"
        class="sister-stat-card card-synced"
        :class="{ active: activeSisterFilter === 'synced' }"
        @click="activeSisterFilter = activeSisterFilter === 'synced' ? 'all' : 'synced'"
      >
        <div class="stat-icon-wrapper synced-icon">
          <span>🏛️</span>
        </div>
        <div class="stat-content">
          <div class="stat-label-flex">
            <span class="stat-label">Dosen SISTER</span>
            <span class="stat-badge-exact">128 SDM</span>
          </div>
          <div class="stat-number text-emerald">{{ sisterStats.synced }}</div>
          <div class="stat-desc">Terverifikasi Kemdiktisaintek</div>
        </div>
      </button>

      <button
        type="button"
        class="sister-stat-card card-unlinked"
        :class="{ active: activeSisterFilter === 'unlinked' }"
        @click="activeSisterFilter = activeSisterFilter === 'unlinked' ? 'all' : 'unlinked'"
      >
        <div class="stat-icon-wrapper unlinked-icon">
          <span>⚠️</span>
        </div>
        <div class="stat-content">
          <div class="stat-label">Khusus SIKUMP</div>
          <div class="stat-number text-amber">{{ sisterStats.unlinked }}</div>
          <div class="stat-desc">Belum Terdaftar di SISTER</div>
        </div>
      </button>

      <button
        type="button"
        class="sister-stat-card card-active"
        :class="{ active: activeSisterFilter === 'active' }"
        @click="activeSisterFilter = activeSisterFilter === 'active' ? 'all' : 'active'"
      >
        <div class="stat-icon-wrapper active-icon">
          <span>✅</span>
        </div>
        <div class="stat-content">
          <div class="stat-label">Dosen Aktif</div>
          <div class="stat-number text-indigo">{{ sisterStats.aktif }}</div>
          <div class="stat-desc">{{ sisterStats.nonAktif }} Tubel / Cuti / Non-Aktif</div>
        </div>
      </button>
    </div>

    <!-- Filter Toolbar -->
    <div class="filter-toolbar glass-card">
      <div class="filter-controls">
        <input
          v-model="search"
          @input="handleSearch"
          type="text"
          placeholder="Cari Nama, NUPTK, NIDN, atau NIK..."
          class="glass-input"
        />
        <select v-model="selectedProdi" class="glass-input">
          <option value="">Semua Program Studi</option>
          <option v-for="p in prodiOptions" :key="p" :value="p">{{ p }}</option>
        </select>
        <select v-model="selectedStatus" class="glass-input">
          <option value="">Semua Status Keaktifan</option>
          <option value="1">Aktif</option>
          <option value="2">Tugas Belajar</option>
          <option value="3">Izin Belajar</option>
          <option value="4">Cuti</option>
          <option value="5">Non-Aktif</option>
        </select>
        <select v-model="selectedEdu" class="glass-input">
          <option value="">Semua Jenjang</option>
          <option value="S3">S3 - Doktor</option>
          <option value="S2">S2 - Magister</option>
          <option value="S1">S1 - Sarjana</option>
        </select>
      </div>
      <div class="filter-summary">
        <span>Menampilkan <strong>{{ filteredEmployees.length }}</strong> dari {{ employees.length }} dosen</span>
        <button
          v-if="search || selectedProdi || selectedStatus || selectedEdu || activeSisterFilter !== 'all'"
          type="button"
          class="btn-reset-filter"
          @click="resetFilters"
        >
          Reset Filter
        </button>
      </div>
    </div>

    <!-- Modal Dosen -->
    <KepegawaianEmployeeModal 
      :show="showAddModal" 
      :type="'1'" 
      @close="showAddModal = false" 
      @success="handleSuccess"
    />

    <!-- SISTER Diff Modal -->
    <SisterDiffModal
      v-if="selectedDosen"
      :show="showSisterModal"
      :nik="selectedDosen.nik"
      :dosen-name="selectedDosen.name"
      @update:show="showSisterModal = $event"
      @synced="refresh"
    />

    <!-- Status Change Modal -->
    <KepegawaianStatusChangeModal
      :show="showStatusModal"
      :employee="statusTargetEmployee"
      @close="showStatusModal = false"
      @success="handleStatusSuccess"
    />

    <!-- Modern Alert & Confirm -->
    <UiModernConfirm />

    <div class="glass-card table-section">
      <template v-if="employeesData?.success">
        <div class="table-scroll" v-if="filteredEmployees.length > 0">
        <table class="premium-table">
          <thead>
            <tr>
              <th>NUPTK / NIDN</th>
              <th>NIK</th>
              <th>Nama Lengkap</th>
              <th>Program Studi</th>
              <th>Status Keaktifan</th>
              <th>Status SISTER</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="emp in filteredEmployees" :key="emp.nik">
              <td class="nik-cell">
                <div>{{ emp.nuptk || '-' }}</div>
                <div v-if="emp.nidn" class="nidn-sub">NIDN: {{ emp.nidn }}</div>
              </td>
              <td class="nik-cell" style="color: var(--text-muted)">{{ emp.nik }}</td>
              <td class="name-cell">{{ emp.nama }}</td>
              <td>{{ emp.unit || '-' }}</td>
              <td>
                <button 
                  class="btn-status-toggle" 
                  :class="`status-tag-${emp.status_aktif || '1'}`"
                  @click="openStatusModal(emp)"
                  title="Klik untuk mengubah status keaktifan"
                >
                  <span class="status-dot">●</span>
                  <span>{{ 
                    emp.status_aktif === '1' ? 'Aktif' : 
                    emp.status_aktif === '2' ? 'Tugas Belajar' : 
                    emp.status_aktif === '3' ? 'Izin Belajar' : 
                    emp.status_aktif === '4' ? 'Cuti' : 'Non-Aktif' 
                  }}</span>
                  <span class="edit-hint">✎</span>
                </button>
              </td>
              <td>
                <span v-if="emp.is_sister_linked || (emp.id_sdm_sister && String(emp.id_sdm_sister).includes('-'))" class="badge-sister-linked" title="Terhubung dan terverifikasi dari 128 Dosen SISTER Kemdiktisaintek">
                  <span class="badge-icon">🏛️</span> SISTER (128 SDM)
                </span>
                <span v-else-if="emp.nidn" class="badge-sister-nidn" title="Memiliki NIDN tetapi belum terpetakan di SISTER">
                  ● NIDN Ada (Belum Sinkron)
                </span>
                <span v-else class="badge-sister-unlinked" title="Belum memiliki data SISTER">
                  ○ Khusus SIKUMP
                </span>
              </td>
              <td>
                <div class="table-actions">
                  <button 
                    class="btn-inspect-sister" 
                    @click="openSisterDiff(emp)"
                    title="Buka Inspeksi Komparasi SISTER DIKTI"
                  >
                    🔍 SISTER
                  </button>
                  <NuxtLink :to="`/kepegawaian/${emp.nik}`" class="btn-view">Detail ↗</NuxtLink>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        </div>
        <div v-else class="empty-state">
          <p>Data dosen tidak ditemukan untuk filter ini.</p>
          <button type="button" class="btn-reset-filter" @click="resetFilters">
            Tampilkan Semua Dosen
          </button>
        </div>
      </template>
      <div v-else class="loading-state">Menghubungkan ke database dosen...</div>
    </div>
  </div>
</template>

<style scoped>
.page-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 1rem;
  flex-wrap: wrap;
  margin-bottom: 1.75rem;
}

h1 { font-size: 2.1rem; font-weight: 900; margin-bottom: 0.25rem; color: #0f172a; }
.subtitle { color: #64748b; font-weight: 500; }

.action-group { display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap; }

.btn-export-csv {
  background: #ffffff;
  color: #0f172a;
  border: 1px solid #cbd5e1;
  padding: 0.8rem 1.2rem;
  border-radius: 12px;
  font-weight: 700;
  font-size: 0.875rem;
  cursor: pointer;
  transition: all 0.2s ease;
}

.btn-export-csv:hover {
  background: #f8fafc;
  border-color: #94a3b8;
  transform: translateY(-1px);
}

.filter-toolbar {
  padding: 1rem 1.25rem;
  margin-bottom: 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.filter-controls {
  display: grid;
  grid-template-columns: 1.5fr repeat(3, 1fr);
  gap: 0.75rem;
}

.filter-summary {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.8rem;
  color: #64748b;
}

.table-section { overflow: hidden; }
.table-scroll { overflow-x: auto; }
.premium-table { width: 100%; border-collapse: collapse; min-width: 960px; }
.premium-table th {
  text-align: left;
  padding: 1rem 1.1rem;
  color: #64748b;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
  font-size: 0.72rem;
  text-transform: uppercase;
  font-weight: 800;
  letter-spacing: 0.04em;
}
.premium-table td {
  padding: 1.05rem 1.1rem;
  border-bottom: 1px solid #f1f5f9;
  color: #475569;
  vertical-align: middle;
}
.premium-table tbody tr:hover td {
  background: #fafbff;
}
.name-cell { font-weight: 800; font-size: 0.94rem; color: #0f172a; }
.btn-view { 
  display: inline-block;
  white-space: nowrap;
  color: var(--primary); 
  text-decoration: none; 
  font-weight: 700; 
  font-size: 0.9rem; 
  padding: 0.5rem 1rem; 
  background: rgba(99,102,241,0.08); 
  border-radius: 8px; 
  transition: 0.2s; 
}
.btn-view:hover { background: var(--primary); color: white; transform: translateY(-2px); box-shadow: 0 4px 12px rgba(99, 102, 241, 0.2); }

.empty-state, .loading-state { text-align: center; padding: 5rem; color: var(--text-muted); }

.btn-sister-sync {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  background: linear-gradient(135deg, #4f46e5 0%, #3b82f6 100%);
  color: white;
  border: none;
  padding: 0.85rem 1.25rem;
  border-radius: 12px;
  font-weight: 700;
  font-size: 0.875rem;
  cursor: pointer;
  box-shadow: 0 4px 10px rgba(79, 70, 229, 0.25);
  transition: all 0.2s;
  white-space: nowrap;
}

.btn-sister-sync:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 6px 14px rgba(79, 70, 229, 0.35);
}

.btn-sister-sync:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

.nidn-sub {
  font-size: 0.75rem;
  color: #6366f1;
  font-weight: 600;
  margin-top: 0.2rem;
}

.badge-sister-linked {
  display: inline-block;
  background: rgba(16, 185, 129, 0.12);
  color: #047857;
  font-size: 0.75rem;
  font-weight: 800;
  padding: 0.3rem 0.65rem;
  border-radius: 999px;
  border: 1px solid rgba(16, 185, 129, 0.25);
  white-space: nowrap;
}

.badge-sister-nidn {
  display: inline-block;
  background: rgba(245, 158, 11, 0.12);
  color: #b45309;
  font-size: 0.75rem;
  font-weight: 800;
  padding: 0.3rem 0.65rem;
  border-radius: 999px;
  border: 1px solid rgba(245, 158, 11, 0.25);
  white-space: nowrap;
}

.badge-sister-unlinked {
  display: inline-block;
  background: #f1f5f9;
  color: #64748b;
  font-size: 0.75rem;
  font-weight: 700;
  padding: 0.3rem 0.65rem;
  border-radius: 999px;
  border: 1px solid #e2e8f0;
  white-space: nowrap;
}

/* Stat Cards */
.sister-stats-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1rem;
  margin-bottom: 1.5rem;
}

.sister-stat-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 1rem;
  background: #ffffff;
  padding: 1.15rem 1.25rem;
  border-radius: 16px;
  border: 1.5px solid #e2e8f0;
  text-align: left;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  overflow: hidden;
}

.sister-stat-card:hover {
  border-color: #c7d2fe;
  transform: translateY(-2px);
  box-shadow: 0 10px 24px -10px rgba(79, 70, 229, 0.18);
}

.sister-stat-card.active {
  border-color: #4f46e5;
  background: #fafaff;
  box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.12);
}

.stat-icon-wrapper {
  width: 46px;
  height: 46px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.35rem;
  flex-shrink: 0;
}

.total-icon { background: #eef2ff; }
.synced-icon { background: #ecfdf5; }
.unlinked-icon { background: #fffbeb; }
.active-icon { background: #eef2ff; }
.text-indigo { color: #4f46e5; }

@media (max-width: 1024px) {
  .sister-stats-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .filter-controls { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 640px) {
  .sister-stats-grid { grid-template-columns: 1fr; }
  .filter-controls { grid-template-columns: 1fr; }
}

.stat-content {
  flex: 1;
  min-width: 0;
}

.stat-label-flex {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.stat-label {
  font-size: 0.825rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: #64748b;
}

.stat-badge-percent {
  font-size: 0.7rem;
  font-weight: 800;
  background: #10b981;
  color: white;
  padding: 0.15rem 0.45rem;
  border-radius: 999px;
}

.stat-badge-exact {
  font-size: 0.7rem;
  font-weight: 800;
  background: linear-gradient(135deg, #10b981, #059669);
  color: white;
  padding: 0.18rem 0.55rem;
  border-radius: 999px;
  box-shadow: 0 2px 6px rgba(16, 185, 129, 0.25);
}

.badge-icon {
  margin-right: 0.2rem;
  font-size: 0.8rem;
}

.stat-number {
  font-size: 1.85rem;
  font-weight: 900;
  line-height: 1.2;
  margin: 0.2rem 0;
  color: #0f172a;
}

.text-emerald {
  color: #059669;
}

.text-amber {
  color: #d97706;
}

.stat-desc {
  font-size: 0.775rem;
  color: #94a3b8;
  font-weight: 500;
}

.filter-pill {
  position: absolute;
  top: 0.75rem;
  right: 0.75rem;
  background: #4f46e5;
  color: white;
  font-size: 0.65rem;
  font-weight: 800;
  padding: 0.2rem 0.5rem;
  border-radius: 999px;
  letter-spacing: 0.03em;
}

.btn-reset-filter {
  margin-top: 0.75rem;
  background: #4f46e5;
  color: white;
  border: none;
  border-radius: 8px;
  padding: 0.45rem 1rem;
  font-size: 0.825rem;
  font-weight: 600;
  cursor: pointer;
}

/* Quick Status Toggle Button */
.btn-status-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.35rem 0.7rem;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 700;
  cursor: pointer;
  border: 1px solid transparent;
  transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  white-space: nowrap;
}

.btn-status-toggle:hover {
  transform: translateY(-1px);
  filter: brightness(0.96);
}

.status-dot {
  font-size: 0.8rem;
  line-height: 1;
}

.edit-hint {
  font-size: 0.7rem;
  opacity: 0.6;
}

.status-tag-1 {
  background: rgba(16, 185, 129, 0.12);
  color: #047857;
  border-color: rgba(16, 185, 129, 0.25);
}

.status-tag-0, .status-tag-5 {
  background: rgba(239, 68, 68, 0.1);
  color: #b91c1c;
  border-color: rgba(239, 68, 68, 0.25);
}

.status-tag-2 {
  background: rgba(59, 130, 246, 0.1);
  color: #1d4ed8;
  border-color: rgba(59, 130, 246, 0.25);
}

.status-tag-3 {
  background: rgba(99, 102, 241, 0.1);
  color: #4338ca;
  border-color: rgba(99, 102, 241, 0.25);
}

.status-tag-4 {
  background: rgba(245, 158, 11, 0.12);
  color: #b45309;
  border-color: rgba(245, 158, 11, 0.25);
}

.table-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.btn-inspect-sister {
  background: rgba(99, 102, 241, 0.1);
  color: #4f46e5;
  border: 1px solid rgba(99, 102, 241, 0.2);
  padding: 0.5rem 0.75rem;
  border-radius: 8px;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}

.btn-inspect-sister:hover {
  background: #4f46e5;
  color: white;
  transform: translateY(-2px);
}

.spinner-sm {
  width: 14px;
  height: 14px;
  border: 2px solid #ffffff;
  border-top-color: transparent;
  border-radius: 50%;
  display: inline-block;
  animation: spin 0.8s linear infinite;
}

/* Bulk Sync Overlay Modal */
.bulk-sync-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.65);
  backdrop-filter: blur(8px);
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  animation: fadeIn 0.25s ease-out;
}

.bulk-sync-modal {
  background: white;
  border-radius: 20px;
  padding: 2.5rem 2rem;
  max-width: 480px;
  width: 100%;
  text-align: center;
  box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.25);
  border: 1px solid rgba(255, 255, 255, 0.8);
  animation: popIn 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.sync-animation-wrap {
  position: relative;
  width: 72px;
  height: 72px;
  margin: 0 auto 1.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
}

.sync-icon-badge {
  font-size: 2.2rem;
  position: relative;
  z-index: 2;
}

.sync-pulse-ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: linear-gradient(135deg, rgba(79, 70, 229, 0.2), rgba(59, 130, 246, 0.2));
  animation: pulseScale 1.8s ease-in-out infinite;
}

.sync-modal-title {
  font-size: 1.35rem;
  font-weight: 800;
  color: #1e293b;
  margin-bottom: 0.5rem;
}

.sync-status-msg {
  font-size: 0.95rem;
  font-weight: 600;
  color: #4f46e5;
  margin-bottom: 1.5rem;
  min-height: 1.5rem;
}

.sync-loading-bar {
  height: 6px;
  width: 100%;
  background: #f1f5f9;
  border-radius: 999px;
  overflow: hidden;
  position: relative;
  margin-bottom: 1.25rem;
}

.sync-loading-indeterminate {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 40%;
  background: linear-gradient(90deg, #4f46e5, #3b82f6);
  border-radius: 999px;
  animation: indeterminateBar 1.5s infinite ease-in-out;
}

.sync-loading-determinate {
  height: 100%;
  background: linear-gradient(90deg, #10b981, #4f46e5);
  border-radius: 999px;
  transition: width 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.progress-details {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.775rem;
  color: #334155;
  font-weight: 600;
}

.progress-pct {
  color: #4f46e5;
}

.sync-last-dosen {
  font-size: 0.78rem;
  color: #64748b;
  margin-bottom: 0.75rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sync-records-summary {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 0.75rem 1rem;
  margin-bottom: 1rem;
  text-align: left;
}

.records-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.76rem;
  color: #475569;
  padding-bottom: 0.5rem;
  margin-bottom: 0.5rem;
  border-bottom: 1px solid #e2e8f0;
}

.records-header strong {
  color: #059669;
  font-size: 0.85rem;
}

.records-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.35rem 0.75rem;
  font-size: 0.75rem;
  color: #475569;
}

.sync-subnotice {
  font-size: 0.8rem;
  color: #94a3b8;
  line-height: 1.4;
}

@keyframes indeterminateBar {
  0% { left: -40%; width: 40%; }
  50% { width: 60%; }
  100% { left: 100%; width: 40%; }
}

@keyframes pulseScale {
  0% { transform: scale(0.9); opacity: 0.8; }
  50% { transform: scale(1.25); opacity: 0.3; }
  100% { transform: scale(0.9); opacity: 0.8; }
}

@keyframes fadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes popIn {
  from { opacity: 0; transform: scale(0.92); }
  to { opacity: 1; transform: scale(1); }
}

@keyframes spin {
  to { transform: rotate(360deg); }
}
</style>
