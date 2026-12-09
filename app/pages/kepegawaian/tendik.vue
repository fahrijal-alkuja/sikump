<script setup lang="ts">
import { ref, computed } from 'vue'

const search = ref('')
const selectedBiro = ref('')
const selectedStatus = ref('')
const selectedIkatan = ref('')
const activeQuickFilter = ref<'all' | 'active' | 'incomplete_docs' | 'alerts'>('all')

const showAddModal = ref(false)
const category = '2' // Fixed to Tendik
const { showAlert, askConfirm } = useAlert()

// Status Keaktifan Modal State
const showStatusModal = ref(false)
const statusTargetEmployee = ref<{ nik: string; nama: string; status_aktif: string; type?: string } | null>(null)

// Mutasi Unit Modal State
const showMutasiModal = ref(false)
const mutasiTargetEmployee = ref<{ nik: string; nama: string; unit?: string; id_biro?: string } | null>(null)

const resettingNik = ref<string | null>(null)

const openStatusModal = (emp: any) => {
  statusTargetEmployee.value = {
    nik: emp.nik,
    nama: emp.nama || emp.nik,
    status_aktif: String(emp.status_aktif || '1'),
    type: 'karyawan'
  }
  showStatusModal.value = true
}

const openMutasiModal = (emp: any) => {
  mutasiTargetEmployee.value = {
    nik: emp.nik,
    nama: emp.nama || emp.nik,
    unit: emp.unit || '-',
    id_biro: emp.id_biro || ''
  }
  showMutasiModal.value = true
}

const handleStatusSuccess = (msg: string) => {
  showAlert(msg || 'Status keaktifan tendik berhasil diperbarui', 'success')
  refresh()
}

const handleMutasiSuccess = (msg: string) => {
  showAlert(msg || 'Mutasi unit tendik berhasil disimpan', 'success')
  refresh()
}

// Fetch Bureaus for Filter & Mutasi Modal
const { data: biroData } = await useFetch('/api/kepegawaian/biro')
const bureaus = computed(() => {
  const d = biroData.value as any
  return d?.success ? d.data : []
})

// Fetch Personnel with Biro filter
// @ts-ignore
const { data: employeesData, refresh } = await useFetch('/api/kepegawaian', {
  watch: [selectedBiro],
  query: {
    search,
    ikatan_kerja: category,
    biro_id: selectedBiro
  }
})

const handleSearch = () => refresh()
const handleSuccess = () => {
  showAddModal.value = false
  refresh()
}

const employees = computed<any[]>(() => {
  const d = employeesData.value as any
  return d?.success ? d.data : []
})

// Stat Card Metrics
const tendikStats = computed(() => {
  const list = employees.value
  const total = list.length
  const tetap = list.filter(e => e.ikatan_kerja_code === '1').length
  const kontrak = list.filter(e => e.ikatan_kerja_code === '2').length
  const aktif = list.filter(e => !e.status_aktif || e.status_aktif === '1').length
  const nonAktif = total - aktif
  const docsComplete = list.filter(e => (e.docs_count || 0) >= 5).length
  const docsIncomplete = total - docsComplete
  const alertsCount = list.filter(e => e.is_near_retirement || e.contract_alert).length

  return {
    total,
    tetap,
    kontrak,
    aktif,
    nonAktif,
    docsComplete,
    docsIncomplete,
    docsPct: total > 0 ? Math.round((docsComplete / total) * 100) : 0,
    alertsCount
  }
})

// Client-side filtered list for quick cards & dropdowns
const filteredEmployees = computed(() => {
  return employees.value.filter((emp) => {
    if (selectedIkatan.value && emp.ikatan_kerja_code !== selectedIkatan.value) return false
    if (selectedStatus.value) {
      const st = String(emp.status_aktif || '1')
      if (st !== selectedStatus.value) return false
    }
    if (activeQuickFilter.value === 'active') {
      return !emp.status_aktif || emp.status_aktif === '1'
    }
    if (activeQuickFilter.value === 'incomplete_docs') {
      return (emp.docs_count || 0) < 5
    }
    if (activeQuickFilter.value === 'alerts') {
      return Boolean(emp.is_near_retirement || emp.contract_alert)
    }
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

const formatLastLogin = (unixTs?: number | null) => {
  if (!unixTs) return 'Belum pernah login'
  try {
    return new Date(unixTs * 1000).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    })
  } catch {
    return '-'
  }
}

const buildWaReminderLink = (emp: any) => {
  const digits = String(emp.telepon || '').replace(/\D/g, '')
  if (!digits) return ''
  const phone = digits.startsWith('0') ? `62${digits.slice(1)}` : digits.startsWith('62') ? digits : `62${digits}`
  const missing = Array.isArray(emp.missing_docs) && emp.missing_docs.length > 0
    ? emp.missing_docs.join(', ')
    : 'berkas kepegawaian'
  const msg = `Assalamu'alaikum Wr. Wb. Yth. ${emp.nama}, mohon bantuannya untuk melengkapi berkas digital di SIKUMP UNIKARTA (https://sikump.unikarta.ac.id) berupa: ${missing}. Terima kasih.`
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
}

const handleResetPassword = (emp: any) => {
  const actionTitle = emp.has_account ? 'Reset Password Akun Tendik' : 'Buat Akun Self-Service Tendik'
  const actionMsg = emp.has_account
    ? `Password akun self-service milik ${emp.nama} akan direset kembali ke NIK (${emp.nik}). Lanjutkan?`
    : `Sistem akan membuat akun login self-service baru untuk ${emp.nama} dengan username & password NIK (${emp.nik}). Lanjutkan?`

  askConfirm(actionTitle, actionMsg, async () => {
    resettingNik.value = emp.nik
    try {
      const res = await $fetch<any>(`/api/kepegawaian/${emp.nik}/reset-password`, { method: 'POST' })
      if (res.success) {
        showAlert(res.message, 'success')
        await refresh()
      } else {
        showAlert(res.message || 'Gagal memproses akun', 'error')
      }
    } catch (err: any) {
      showAlert(err?.data?.statusMessage || err?.data?.message || 'Gagal menghubungi server', 'error')
    } finally {
      resettingNik.value = null
    }
  })
}

const exportToCsv = () => {
  const rows = filteredEmployees.value
  if (rows.length === 0) {
    showAlert('Tidak ada data tendik untuk diekspor', 'error')
    return
  }

  const headers = [
    'NIK', 'Nama Lengkap', 'Unit / Biro', 'Ikatan Kerja', 'Status Keaktifan',
    'Pendidikan Terakhir', 'Jenis Kelamin', 'Masa Kerja', 'Est. Pensiun',
    'Kelengkapan Berkas', 'Berkas Kurang', 'Status Akun', 'No. HP / WA'
  ]

  const escapeCsv = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`

  const lines = [
    headers.map(escapeCsv).join(','),
    ...rows.map((e) => [
      e.nik,
      e.nama,
      e.unit || '-',
      e.ikatan_kerja,
      formatStatusLabel(e.status_aktif),
      e.pendidikan_terakhir || '-',
      e.jenis_kelamin === 'P' ? 'Perempuan' : 'Laki-laki',
      e.masa_kerja_label || '-',
      e.pensiun_year || '-',
      `${e.docs_count || 0}/${e.docs_total || 5}`,
      (e.missing_docs || []).join('; ') || 'Lengkap',
      e.has_account ? (e.user_active ? 'Aktif' : 'Nonaktif') : 'Belum Ada Akun',
      e.telepon || '-'
    ].map(escapeCsv).join(','))
  ]

  const bom = '\uFEFF'
  const blob = new Blob([bom + lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `rekap-tendik-unikarta-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
  showAlert(`Berhasil mengekspor ${rows.length} data tendik ke CSV.`, 'success')
}

const resetFilters = () => {
  search.value = ''
  selectedBiro.value = ''
  selectedStatus.value = ''
  selectedIkatan.value = ''
  activeQuickFilter.value = 'all'
  refresh()
}
</script>

<template>
  <div class="kepegawaian-page">
    <div class="page-header">
      <div>
        <h1>Manajemen Data Tendik</h1>
        <p class="subtitle">Kelola administrasi, kelengkapan berkas, mutasi unit, dan akun staf UNIKARTA</p>
      </div>
      <div class="header-cta">
        <button type="button" class="btn-export-csv" @click="exportToCsv" title="Ekspor data terfilter ke Excel (CSV)">
          📥 Export CSV
        </button>
        <button type="button" class="btn-primary-lux" @click="showAddModal = true">+ Tambah Tendik Baru</button>
      </div>
    </div>

    <!-- #1 Stat Cards & Quick Filters -->
    <div class="tendik-stats-grid">
      <button
        type="button"
        class="stat-card"
        :class="{ active: activeQuickFilter === 'all' }"
        @click="activeQuickFilter = 'all'"
      >
        <div class="stat-icon icon-indigo">👥</div>
        <div class="stat-body">
          <div class="stat-label">Total Tendik</div>
          <div class="stat-value">{{ tendikStats.total }}</div>
          <div class="stat-meta">{{ tendikStats.tetap }} Tetap • {{ tendikStats.kontrak }} Kontrak</div>
        </div>
      </button>

      <button
        type="button"
        class="stat-card"
        :class="{ active: activeQuickFilter === 'active' }"
        @click="activeQuickFilter = activeQuickFilter === 'active' ? 'all' : 'active'"
      >
        <div class="stat-icon icon-emerald">✅</div>
        <div class="stat-body">
          <div class="stat-label">Tendik Aktif</div>
          <div class="stat-value text-emerald">{{ tendikStats.aktif }}</div>
          <div class="stat-meta">{{ tendikStats.nonAktif }} Cuti / Tubel / Non-Aktif</div>
        </div>
      </button>

      <button
        type="button"
        class="stat-card"
        :class="{ active: activeQuickFilter === 'incomplete_docs' }"
        @click="activeQuickFilter = activeQuickFilter === 'incomplete_docs' ? 'all' : 'incomplete_docs'"
      >
        <div class="stat-icon icon-amber">📂</div>
        <div class="stat-body">
          <div class="stat-label">Berkas Belum Lengkap</div>
          <div class="stat-value text-amber">{{ tendikStats.docsIncomplete }}</div>
          <div class="stat-meta">{{ tendikStats.docsComplete }} Lengkap ({{ tendikStats.docsPct }}%)</div>
        </div>
      </button>

      <button
        type="button"
        class="stat-card"
        :class="{ active: activeQuickFilter === 'alerts' }"
        @click="activeQuickFilter = activeQuickFilter === 'alerts' ? 'all' : 'alerts'"
      >
        <div class="stat-icon icon-rose">⏰</div>
        <div class="stat-body">
          <div class="stat-label">Peringatan Kontrak / Pensiun</div>
          <div class="stat-value text-rose">{{ tendikStats.alertsCount }}</div>
          <div class="stat-meta">Kontrak H-60 atau Pensiun ≤ 2 Thn</div>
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
          placeholder="Cari NIK atau Nama Tendik..."
          class="glass-input filter-search"
        />
        <select v-model="selectedBiro" class="glass-input filter-select">
          <option value="">Semua Unit / Biro</option>
          <option v-for="b in bureaus" :key="b.id" :value="b.id">{{ b.nama }}</option>
        </select>
        <select v-model="selectedIkatan" class="glass-input filter-select">
          <option value="">Semua Ikatan Kerja</option>
          <option value="1">Tendik Tetap</option>
          <option value="2">Tendik Kontrak</option>
          <option value="3">Pegawai Luar Biasa</option>
        </select>
        <select v-model="selectedStatus" class="glass-input filter-select">
          <option value="">Semua Status</option>
          <option value="1">Aktif</option>
          <option value="2">Tugas Belajar</option>
          <option value="3">Izin Belajar</option>
          <option value="4">Cuti</option>
          <option value="5">Non-Aktif</option>
        </select>
      </div>
      <div class="filter-summary">
        <span>Menampilkan <strong>{{ filteredEmployees.length }}</strong> dari {{ employees.length }} tendik</span>
        <button
          v-if="search || selectedBiro || selectedIkatan || selectedStatus || activeQuickFilter !== 'all'"
          type="button"
          class="btn-reset"
          @click="resetFilters"
        >
          Reset Filter
        </button>
      </div>
    </div>

    <!-- Modals -->
    <KepegawaianEmployeeModal
      :show="showAddModal"
      :type="'2'"
      @close="showAddModal = false"
      @success="handleSuccess"
    />

    <KepegawaianStatusChangeModal
      :show="showStatusModal"
      :employee="statusTargetEmployee"
      @close="showStatusModal = false"
      @success="handleStatusSuccess"
    />

    <KepegawaianMutasiUnitModal
      :show="showMutasiModal"
      :employee="mutasiTargetEmployee"
      :bureaus="bureaus"
      @close="showMutasiModal = false"
      @success="handleMutasiSuccess"
    />

    <UiModernAlert />
    <UiModernConfirm />

    <!-- Table Section -->
    <div class="glass-card table-section">
      <template v-if="employeesData?.success">
        <div class="table-scroll" v-if="filteredEmployees.length > 0">
          <table class="premium-table">
            <thead>
              <tr>
                <th>Pegawai & NIK</th>
                <th>Unit / Ikatan</th>
                <th>Status Keaktifan</th>
                <th>Berkas Wajib (5)</th>
                <th>Masa Kerja & Pensiun</th>
                <th>Akun Self-Service</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="emp in filteredEmployees" :key="emp.nik">
                <td>
                  <div class="name-cell">{{ emp.nama }}</div>
                  <div class="nik-sub">{{ emp.nik }} • {{ emp.pendidikan_terakhir || '-' }}</div>
                </td>
                <td>
                  <span class="unit-badge">{{ emp.unit || '-' }}</span>
                  <div class="ikatan-sub">{{ emp.ikatan_kerja }}</div>
                </td>
                <td>
                  <button
                    type="button"
                    class="btn-status-toggle"
                    :class="`status-tag-${emp.status_aktif || '1'}`"
                    @click="openStatusModal(emp)"
                    title="Klik untuk mengubah status keaktifan"
                  >
                    <span class="status-dot">●</span>
                    <span>{{ formatStatusLabel(emp.status_aktif) }}</span>
                    <span class="edit-hint">✎</span>
                  </button>
                </td>
                <td>
                  <div
                    class="docs-meter"
                    :title="emp.missing_docs?.length ? `Belum lengkap: ${emp.missing_docs.join(', ')}` : 'Semua 5 berkas wajib lengkap'"
                  >
                    <div class="docs-meter-top">
                      <span :class="['docs-fraction', emp.docs_count >= 5 ? 'docs-ok' : 'docs-warn']">
                        {{ emp.docs_count || 0 }}/5 Berkas
                      </span>
                      <a
                        v-if="(emp.docs_count || 0) < 5 && emp.telepon"
                        :href="buildWaReminderLink(emp)"
                        target="_blank"
                        rel="noopener"
                        class="btn-wa-mini"
                        title="Kirim pengingat WA untuk melengkapi berkas"
                      >
                        💬 WA
                      </a>
                    </div>
                    <div class="docs-bar">
                      <div
                        class="docs-bar-fill"
                        :class="emp.docs_count >= 5 ? 'fill-ok' : emp.docs_count >= 3 ? 'fill-mid' : 'fill-low'"
                        :style="{ width: `${emp.data_quality || 0}%` }"
                      ></div>
                    </div>
                    <div v-if="emp.missing_docs?.length" class="docs-missing-hint">
                      Kurang: {{ emp.missing_docs.slice(0, 2).join(', ') }}<span v-if="emp.missing_docs.length > 2"> +{{ emp.missing_docs.length - 2 }}</span>
                    </div>
                  </div>
                </td>
                <td>
                  <div class="career-cell">
                    <div class="masa-kerja">MK: <strong>{{ emp.masa_kerja_label || '-' }}</strong></div>
                    <div v-if="emp.contract_alert === 'expired'" class="alert-chip chip-danger">
                      Kontrak Habis
                    </div>
                    <div v-else-if="emp.contract_alert === 'warning'" class="alert-chip chip-warn">
                      Kontrak H-{{ emp.days_to_contract_end }}
                    </div>
                    <div v-else-if="emp.is_near_retirement" class="alert-chip chip-warn">
                      Pensiun {{ emp.pensiun_year }}
                    </div>
                    <div v-else-if="emp.pensiun_year" class="pensiun-sub">
                      Pensiun: {{ emp.pensiun_year }}
                    </div>
                  </div>
                </td>
                <td>
                  <div class="account-cell">
                    <span :class="['acc-badge', emp.has_account ? 'acc-ok' : 'acc-none']">
                      {{ emp.has_account ? '● Aktif' : '○ Belum Ada' }}
                    </span>
                    <div class="acc-sub">{{ emp.has_account ? formatLastLogin(emp.user_last_login) : 'Belum dibuat' }}</div>
                  </div>
                </td>
                <td>
                  <div class="row-actions">
                    <button
                      type="button"
                      class="btn-action-pill btn-mutasi"
                      @click="openMutasiModal(emp)"
                      title="Mutasi / Pindah Unit Kerja"
                    >
                      ⇄ Mutasi
                    </button>
                    <button
                      type="button"
                      class="btn-action-pill btn-reset-pw"
                      :disabled="resettingNik === emp.nik"
                      @click="handleResetPassword(emp)"
                      :title="emp.has_account ? 'Reset Password ke NIK' : 'Buat Akun Self-Service'"
                    >
                      {{ resettingNik === emp.nik ? '...' : (emp.has_account ? '🔑 Reset' : '➕ Akun') }}
                    </button>
                    <NuxtLink :to="`/kepegawaian/${emp.nik}`" class="btn-view">Detail ↗</NuxtLink>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="empty-state">
          <p>Data tenaga kependidikan tidak ditemukan untuk filter ini.</p>
          <button type="button" class="btn-reset" @click="resetFilters">Tampilkan Semua Tendik</button>
        </div>
      </template>
      <div v-else class="loading-state">Menghubungkan ke database tendik...</div>
    </div>
  </div>
</template>

<style scoped>
.page-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 1rem;
  margin-bottom: 1.75rem;
  flex-wrap: wrap;
}

h1 { font-size: 2.1rem; font-weight: 900; margin-bottom: 0.25rem; color: #0f172a; }
.subtitle { color: #64748b; font-weight: 500; }

.header-cta {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.btn-export-csv {
  background: #ffffff;
  color: #0f172a;
  border: 1px solid #cbd5e1;
  padding: 0.8rem 1.25rem;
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

/* Stat Cards */
.tendik-stats-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1rem;
  margin-bottom: 1.5rem;
}

.stat-card {
  display: flex;
  align-items: center;
  gap: 1rem;
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  border-radius: 16px;
  padding: 1.15rem 1.25rem;
  text-align: left;
  cursor: pointer;
  transition: all 0.2s ease;
}

.stat-card:hover {
  border-color: #c7d2fe;
  transform: translateY(-2px);
  box-shadow: 0 10px 24px -10px rgba(79, 70, 229, 0.18);
}

.stat-card.active {
  border-color: #4f46e5;
  background: #fafaff;
  box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.12);
}

.stat-icon {
  width: 46px;
  height: 46px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.35rem;
  flex-shrink: 0;
}

.icon-indigo { background: #eef2ff; }
.icon-emerald { background: #ecfdf5; }
.icon-amber { background: #fffbeb; }
.icon-rose { background: #fff1f2; }

.stat-label { font-size: 0.72rem; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 0.04em; }
.stat-value { font-size: 1.65rem; font-weight: 900; color: #0f172a; line-height: 1.2; margin: 0.15rem 0; }
.stat-meta { font-size: 0.75rem; color: #64748b; font-weight: 500; }
.text-emerald { color: #059669; }
.text-amber { color: #d97706; }
.text-rose { color: #e11d48; }

/* Filter Toolbar */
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

.btn-reset {
  background: #f1f5f9;
  color: #475569;
  border: none;
  padding: 0.35rem 0.75rem;
  border-radius: 8px;
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
}

.btn-reset:hover { background: #e2e8f0; color: #0f172a; }

/* Table */
.table-section { overflow: hidden; }
.table-scroll { overflow-x: auto; }
.premium-table { width: 100%; border-collapse: collapse; min-width: 1020px; }
.premium-table th {
  text-align: left;
  padding: 1rem 1rem;
  color: #64748b;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
  font-size: 0.72rem;
  text-transform: uppercase;
  font-weight: 800;
  letter-spacing: 0.04em;
}
.premium-table td {
  padding: 1rem;
  border-bottom: 1px solid #f1f5f9;
  color: #475569;
  vertical-align: middle;
}

.name-cell { font-weight: 800; font-size: 0.92rem; color: #0f172a; }
.nik-sub { font-family: monospace; font-size: 0.78rem; color: #64748b; margin-top: 0.15rem; }

.unit-badge {
  display: inline-block;
  background: #eef2ff;
  color: #4f46e5;
  padding: 0.28rem 0.65rem;
  border-radius: 8px;
  font-size: 0.74rem;
  font-weight: 700;
}
.ikatan-sub { font-size: 0.74rem; color: #64748b; margin-top: 0.25rem; }

/* Docs Meter */
.docs-meter { min-width: 150px; }
.docs-meter-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.3rem;
}
.docs-fraction { font-size: 0.76rem; font-weight: 800; }
.docs-ok { color: #059669; }
.docs-warn { color: #d97706; }

.btn-wa-mini {
  background: #dcfce7;
  color: #15803d;
  border: 1px solid #bbf7d0;
  padding: 0.12rem 0.45rem;
  border-radius: 999px;
  font-size: 0.68rem;
  font-weight: 700;
  text-decoration: none;
}
.btn-wa-mini:hover { background: #bbf7d0; }

.docs-bar {
  height: 6px;
  background: #e2e8f0;
  border-radius: 999px;
  overflow: hidden;
}
.docs-bar-fill { height: 100%; border-radius: 999px; transition: width 0.25s ease; }
.fill-ok { background: #10b981; }
.fill-mid { background: #f59e0b; }
.fill-low { background: #ef4444; }
.docs-missing-hint { font-size: 0.68rem; color: #94a3b8; margin-top: 0.25rem; }

/* Career & Alerts */
.masa-kerja { font-size: 0.8rem; color: #334155; }
.pensiun-sub { font-size: 0.72rem; color: #64748b; margin-top: 0.15rem; }
.alert-chip {
  display: inline-block;
  margin-top: 0.25rem;
  padding: 0.18rem 0.5rem;
  border-radius: 6px;
  font-size: 0.68rem;
  font-weight: 800;
}
.chip-danger { background: #fee2e2; color: #b91c1c; }
.chip-warn { background: #fef3c7; color: #b45309; }

/* Account */
.acc-badge { font-size: 0.75rem; font-weight: 700; }
.acc-ok { color: #059669; }
.acc-none { color: #94a3b8; }
.acc-sub { font-size: 0.7rem; color: #64748b; margin-top: 0.15rem; }

/* Status Toggle */
.btn-status-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.32rem 0.65rem;
  border-radius: 999px;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
  border: 1px solid transparent;
  transition: all 0.2s ease;
  white-space: nowrap;
}
.btn-status-toggle:hover { transform: translateY(-1px); filter: brightness(0.96); }
.btn-status-toggle .status-dot { font-size: 0.6rem; }
.btn-status-toggle .edit-hint { font-size: 0.72rem; opacity: 0.5; margin-left: 0.15rem; }
.btn-status-toggle:hover .edit-hint { opacity: 1; }

.status-tag-1 { background: #ecfdf5; color: #059669; border-color: #a7f3d0; }
.status-tag-2 { background: #eff6ff; color: #2563eb; border-color: #bfdbfe; }
.status-tag-3 { background: #f5f3ff; color: #7c3aed; border-color: #ddd6fe; }
.status-tag-4 { background: #fffbeb; color: #d97706; border-color: #fde68a; }
.status-tag-5, .status-tag-0 { background: #fef2f2; color: #dc2626; border-color: #fecaca; }

/* Row Actions */
.row-actions {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: nowrap;
}

.btn-action-pill {
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #334155;
  padding: 0.38rem 0.62rem;
  border-radius: 8px;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s ease;
}

.btn-mutasi:hover { background: #eef2ff; border-color: #c7d2fe; color: #4f46e5; }
.btn-reset-pw:hover:not(:disabled) { background: #fffbeb; border-color: #fde68a; color: #b45309; }
.btn-reset-pw:disabled { opacity: 0.5; cursor: not-allowed; }

.btn-view {
  display: inline-block;
  white-space: nowrap;
  color: var(--primary);
  text-decoration: none;
  font-weight: 700;
  font-size: 0.78rem;
  padding: 0.38rem 0.65rem;
  border-radius: 8px;
  background: #eef2ff;
  transition: all 0.15s ease;
}
.btn-view:hover { background: var(--primary); color: #ffffff; }

.empty-state, .loading-state { padding: 4rem; text-align: center; color: var(--text-muted); }

@media (max-width: 1024px) {
  .tendik-stats-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .filter-controls { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 640px) {
  .tendik-stats-grid { grid-template-columns: 1fr; }
  .filter-controls { grid-template-columns: 1fr; }
}
</style>
