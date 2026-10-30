<!-- app/components/sister/SisterDiffModal.vue -->
<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{
  show: boolean
  nik: string
  dosenName?: string
}>()

const emit = defineEmits<{
  (e: 'update:show', val: boolean): void
  (e: 'synced'): void
}>()

const { showAlert } = useAlert()

const loading = ref(false)
const syncing = ref(false)
const activeTab = ref<'diff' | 'tridharma' | 'bkd'>('diff')
const diffData = ref<any>(null)

const fetchDiff = async () => {
  if (!props.nik) return
  loading.value = true
  try {
    const res = await $fetch<any>(`/api/kepegawaian/sister/diff`, {
      query: { nik: props.nik }
    })
    if (res.success) {
      diffData.value = res.data
    }
  } catch (err: any) {
    showAlert(err?.data?.message || 'Gagal memuat perbandingan data SISTER', 'error')
  } finally {
    loading.value = false
  }
}

watch(
  () => props.show,
  (newVal) => {
    if (newVal) {
      activeTab.value = 'diff'
      fetchDiff()
    } else {
      diffData.value = null
    }
  }
)

const handleSync = async () => {
  if (!props.nik) return
  syncing.value = true
  try {
    const res = await $fetch<any>('/api/kepegawaian/sister/sync', {
      method: 'POST',
      body: { nik: props.nik }
    })
    if (res.success) {
      showAlert(res.message || 'Sinkronisasi SISTER berhasil!', 'success')
      emit('synced')
      await fetchDiff()
    }
  } catch (err: any) {
    showAlert(err?.data?.message || 'Gagal melakukan sinkronisasi SISTER', 'error')
  } finally {
    syncing.value = false
  }
}

const closeModal = () => {
  emit('update:show', false)
}
</script>

<template>
  <div v-if="show" class="modal-overlay" @click.self="closeModal">
    <div class="modal-container glass-card">
      <!-- Header -->
      <div class="modal-header">
        <div class="header-info">
          <div class="badge-dikti">
            <span class="pulse-dot"></span>
            SISTER DIKTI WS 1.0
          </div>
          <h2>Inspeksi & Sinkronisasi SISTER</h2>
          <p class="subtitle">
            Dosen: <strong>{{ dosenName || nik }}</strong> (NIK: {{ nik }})
          </p>
        </div>
        <button class="btn-close" @click="closeModal" aria-label="Tutup modal">&times;</button>
      </div>

      <!-- Navigation Tabs -->
      <div class="modal-tabs">
        <button
          :class="['tab-btn', { active: activeTab === 'diff' }]"
          @click="activeTab = 'diff'"
        >
          🔍 Komparasi Profil & Karir
        </button>
        <button
          :class="['tab-btn', { active: activeTab === 'tridharma' }]"
          @click="activeTab = 'tridharma'"
        >
          📚 Portofolio Tri Dharma
        </button>
        <button
          :class="['tab-btn', { active: activeTab === 'bkd' }]"
          @click="activeTab = 'bkd'"
        >
          ⚖️ Layanan Beban Kerja (BKD)
        </button>
      </div>

      <!-- Body -->
      <div class="modal-body">
        <div v-if="loading" class="loading-state">
          <div class="spinner"></div>
          <p>Menghubungkan ke Web Service SISTER Kemdiktisaintek...</p>
        </div>

        <div v-else-if="diffData">
          <!-- Auth Warning Banner -->
          <div v-if="diffData.sisterConnectionStatus === 'auth_failed'" class="auth-warning-banner">
            <span class="warn-icon">⚠️</span>
            <div class="warn-text">
              <strong>Koneksi API SISTER Ditolak (401 Unauthorized):</strong>
              <p>{{ diffData.sisterErrorMessage || 'Username atau password salah.' }} Server resmi Kemdiktisaintek menolak otorisasi kredensial. Pastikan di portal <strong>Manajemen Akses SISTER</strong> peran akun telah diset ke <strong>Sister WS Basic</strong> aktif dan kredensial API belum di-reset.</p>
            </div>
          </div>

          <!-- Connection Status Card -->
          <div class="status-summary-bar">
            <div class="status-item">
              <span class="label">Status SISTER:</span>
              <span :class="['tag', diffData.sisterConnectionStatus === 'connected' ? 'tag-green' : (diffData.sisterConnectionStatus === 'auth_failed' ? 'tag-red' : 'tag-amber')]">
                {{ diffData.sisterConnectionStatus === 'connected' ? '● Terhubung Aktif' : (diffData.sisterConnectionStatus === 'auth_failed' ? '✕ Otorisasi Gagal (401)' : '◐ Belum Terhubung') }}
              </span>
            </div>
            <div class="status-item">
              <span class="label">ID SDM SISTER:</span>
              <code class="code-val">{{ diffData.id_sdm_sister || diffData.local?.dosen?.nidn || 'Belum Terhubung' }}</code>
            </div>
            <div class="status-item">
              <span class="label">Terakhir Sinkron:</span>
              <span class="val">{{ diffData.last_synced_sister ? new Date(diffData.last_synced_sister).toLocaleString('id-ID') : 'Belum Pernah' }}</span>
            </div>
            <div class="status-item">
              <span class="label">Anomali Data:</span>
              <span :class="['badge-count', diffData.totalDifferences > 0 ? 'badge-warn' : 'badge-ok']">
                {{ diffData.totalDifferences }} Item Beda
              </span>
            </div>
          </div>

          <!-- Tab 1: Diff Profil & Karir -->
          <div v-if="activeTab === 'diff'" class="tab-pane">
            <div class="table-responsive">
              <table class="diff-table">
                <thead>
                  <tr>
                    <th>Parameter Akademik</th>
                    <th>Database SIKUMP</th>
                    <th>Data SISTER DIKTI</th>
                    <th class="text-center">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="d in diffData.fieldDiffs" :key="d.field" :class="{ 'row-diff': !d.match }">
                    <td class="font-bold text-slate-700">{{ d.field }}</td>
                    <td class="text-slate-800">{{ d.local }}</td>
                    <td class="text-indigo-900 font-medium">{{ d.sister }}</td>
                    <td class="text-center">
                      <span v-if="d.match" class="badge-status-match" title="Data Sesuai">✓ Cocok</span>
                      <span v-else class="badge-status-diff" title="Perlu Sinkronisasi">⚠ Berbeda</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- Tab 2: Tri Dharma (Penelitian, Pengabdian, Publikasi) -->
          <div v-if="activeTab === 'tridharma'" class="tab-pane">
            <div class="tridharma-grid">
              <!-- Penelitian -->
              <div class="card-tridharma">
                <div class="card-header">
                  <h4>🔬 Penelitian ({{ diffData.local?.penelitian?.length || 0 }})</h4>
                </div>
                <div class="card-content">
                  <div v-if="!diffData.local?.penelitian?.length" class="empty-text">Belum ada rekaman penelitian</div>
                  <ul v-else class="item-list">
                    <li v-for="p in diffData.local.penelitian" :key="p.id">
                      <div class="item-title">{{ p.judul }}</div>
                      <div class="item-meta">{{ p.skema }} | Tahun: {{ p.tahun }} | Dana: Rp {{ Number(p.dana || 0).toLocaleString('id-ID') }}</div>
                    </li>
                  </ul>
                </div>
              </div>

              <!-- Pengabdian -->
              <div class="card-tridharma">
                <div class="card-header">
                  <h4>🤝 Pengabdian Masyarakat ({{ diffData.local?.pengabdian?.length || 0 }})</h4>
                </div>
                <div class="card-content">
                  <div v-if="!diffData.local?.pengabdian?.length" class="empty-text">Belum ada rekaman PkM</div>
                  <ul v-else class="item-list">
                    <li v-for="p in diffData.local.pengabdian" :key="p.id">
                      <div class="item-title">{{ p.judul }}</div>
                      <div class="item-meta">{{ p.skema }} | Tahun: {{ p.tahun }} | Peran: {{ p.peran }}</div>
                    </li>
                  </ul>
                </div>
              </div>

              <!-- Publikasi Ilmiah -->
              <div class="card-tridharma">
                <div class="card-header">
                  <h4>📖 Publikasi Ilmiah & Jurnal ({{ diffData.local?.publikasi?.length || 0 }})</h4>
                </div>
                <div class="card-content">
                  <div v-if="!diffData.local?.publikasi?.length" class="empty-text">Belum ada publikasi ilmiah</div>
                  <ul v-else class="item-list">
                    <li v-for="p in diffData.local.publikasi" :key="p.id">
                      <div class="item-title">{{ p.judul }}</div>
                      <div class="item-meta">{{ p.nama_jurnal }} ({{ p.tahun }}) | DOI: {{ p.doi || '-' }}</div>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>

          <!-- Tab 3: BKD -->
          <div v-if="activeTab === 'bkd'" class="tab-pane">
            <div class="bkd-container">
              <div v-if="!diffData.local?.bkd?.length" class="empty-box">
                <p>Belum ada riwayat evaluasi Beban Kerja Dosen (BKD) yang ditarik dari SISTER.</p>
                <p class="text-xs text-muted">Klik "Tarik & Sinkronkan Sekarang" untuk mengunduh rekap pemenuhan BKD resmi.</p>
              </div>
              <div v-else class="table-responsive">
                <table class="diff-table">
                  <thead>
                    <tr>
                      <th>Tahun Akademik</th>
                      <th>Semester</th>
                      <th>Pendidikan (SKS)</th>
                      <th>Penelitian (SKS)</th>
                      <th>Pengabdian (SKS)</th>
                      <th>Total SKS</th>
                      <th>Kesimpulan BKD</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="b in diffData.local.bkd" :key="b.id">
                      <td>{{ b.tahun_ajaran }}</td>
                      <td>{{ b.semester }}</td>
                      <td>{{ b.sks_pendidikan }}</td>
                      <td>{{ b.sks_penelitian }}</td>
                      <td>{{ b.sks_pengabdian }}</td>
                      <td class="font-bold">{{ b.total_sks }}</td>
                      <td>
                        <span :class="['badge-bkd', b.status_bkd === 'M' || b.kesimpulan === 'Memenuhi' ? 'badge-ok' : 'badge-warn']">
                          {{ b.kesimpulan || (b.status_bkd === 'M' ? 'MEMENUHI' : 'BELUM MEMENUHI') }}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Footer Actions -->
      <div class="modal-footer">
        <div class="footer-note">
          🔒 <strong>Read-Only Pull:</strong> Hanya menarik data resmi SISTER untuk melengkapi data lokal yang belum ada. Tidak mengubah data di server SISTER.
        </div>
        <div class="footer-btns">
          <button class="btn-secondary-lux" @click="closeModal" :disabled="syncing">
            Tutup
          </button>
          <button class="btn-primary-lux" @click="handleSync" :disabled="syncing">
            <span v-if="syncing" class="spinner-sm"></span>
            <span>{{ syncing ? 'Menyinkronkan...' : '⚡ Tarik & Lengkapi Data Lokal' }}</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.7);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
  padding: 1.5rem;
}

.modal-container {
  width: 100%;
  max-width: 950px;
  max-height: 90vh;
  background: #ffffff;
  border-radius: 20px;
  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid rgba(226, 232, 240, 0.8);
}

.modal-header {
  padding: 1.5rem 2rem;
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  border-bottom: 1px solid #f1f5f9;
}

.badge-dikti {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  background: rgba(99, 102, 241, 0.1);
  color: #4f46e5;
  font-size: 0.75rem;
  font-weight: 800;
  padding: 0.25rem 0.65rem;
  border-radius: 999px;
  margin-bottom: 0.5rem;
}

.pulse-dot {
  width: 6px;
  height: 6px;
  background: #4f46e5;
  border-radius: 50%;
  animation: pulse 1.5s infinite;
}

@keyframes pulse {
  0% { transform: scale(0.95); opacity: 0.7; }
  50% { transform: scale(1.3); opacity: 1; }
  100% { transform: scale(0.95); opacity: 0.7; }
}

.modal-header h2 {
  font-size: 1.35rem;
  font-weight: 800;
  color: #0f172a;
  margin: 0;
}

.subtitle {
  font-size: 0.875rem;
  color: #64748b;
  margin-top: 0.25rem;
}

.btn-close {
  background: none;
  border: none;
  font-size: 1.75rem;
  line-height: 1;
  color: #94a3b8;
  cursor: pointer;
  transition: color 0.2s;
}

.btn-close:hover {
  color: #0f172a;
}

.modal-tabs {
  display: flex;
  gap: 0.5rem;
  padding: 0.75rem 2rem;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
}

.tab-btn {
  background: none;
  border: none;
  padding: 0.6rem 1rem;
  font-size: 0.85rem;
  font-weight: 700;
  color: #64748b;
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.2s;
}

.tab-btn:hover {
  color: #0f172a;
  background: rgba(0, 0, 0, 0.04);
}

.tab-btn.active {
  color: #4f46e5;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}

.modal-body {
  padding: 1.5rem 2rem;
  overflow-y: auto;
  flex: 1;
}

.auth-warning-banner {
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 12px;
  padding: 1rem 1.25rem;
  margin-bottom: 1.5rem;
  display: flex;
  gap: 0.85rem;
  align-items: flex-start;
}

.auth-warning-banner .warn-icon {
  font-size: 1.5rem;
  line-height: 1;
}

.auth-warning-banner .warn-text {
  font-size: 0.85rem;
  color: #991b1b;
}

.auth-warning-banner .warn-text p {
  margin: 0.25rem 0 0;
  color: #b91c1c;
  line-height: 1.4;
}

.status-summary-bar {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 1rem;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 1rem;
  margin-bottom: 1.5rem;
}

.status-item {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.status-item .label {
  font-size: 0.75rem;
  color: #64748b;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.tag {
  font-size: 0.8rem;
  font-weight: 700;
  display: inline-block;
}

.tag-green { color: #10b981; }
.tag-amber { color: #f59e0b; }
.tag-red { color: #ef4444; }

.code-val {
  font-family: monospace;
  font-size: 0.8rem;
  background: #e2e8f0;
  padding: 0.15rem 0.4rem;
  border-radius: 4px;
  color: #334155;
  max-width: fit-content;
}

.badge-count {
  font-size: 0.75rem;
  font-weight: 800;
  padding: 0.2rem 0.5rem;
  border-radius: 6px;
  width: fit-content;
}

.badge-warn { background: #fef3c7; color: #b45309; }
.badge-ok { background: #d1fae5; color: #047857; }

.diff-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.875rem;
}

.diff-table th {
  background: #f1f5f9;
  padding: 0.75rem 1rem;
  font-weight: 700;
  color: #475569;
  text-align: left;
  border-bottom: 2px solid #e2e8f0;
}

.diff-table td {
  padding: 0.85rem 1rem;
  border-bottom: 1px solid #f1f5f9;
}

.row-diff {
  background: #fffbeb;
}

.badge-status-match {
  background: #d1fae5;
  color: #065f46;
  font-size: 0.75rem;
  font-weight: 800;
  padding: 0.25rem 0.5rem;
  border-radius: 6px;
}

.badge-status-diff {
  background: #fee2e2;
  color: #991b1b;
  font-size: 0.75rem;
  font-weight: 800;
  padding: 0.25rem 0.5rem;
  border-radius: 6px;
}

.tridharma-grid {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.card-tridharma {
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  overflow: hidden;
}

.card-tridharma .card-header {
  background: #f8fafc;
  padding: 0.75rem 1rem;
  border-bottom: 1px solid #e2e8f0;
}

.card-tridharma h4 {
  font-size: 0.9rem;
  font-weight: 800;
  color: #1e293b;
  margin: 0;
}

.card-tridharma .card-content {
  padding: 0.75rem 1rem;
}

.item-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.item-title {
  font-size: 0.85rem;
  font-weight: 700;
  color: #0f172a;
}

.item-meta {
  font-size: 0.75rem;
  color: #64748b;
  margin-top: 0.15rem;
}

.empty-text, .empty-box {
  color: #94a3b8;
  font-size: 0.85rem;
  text-align: center;
  padding: 1.5rem;
}

.modal-footer {
  padding: 1.25rem 2rem;
  background: #f8fafc;
  border-top: 1px solid #f1f5f9;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
}

.footer-note {
  font-size: 0.75rem;
  color: #64748b;
  max-width: 480px;
}

.footer-btns {
  display: flex;
  gap: 0.75rem;
}

.spinner {
  width: 36px;
  height: 36px;
  border: 4px solid #e2e8f0;
  border-top-color: #6366f1;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
  margin: 2rem auto 1rem;
}

.spinner-sm {
  width: 14px;
  height: 14px;
  border: 2px solid #ffffff;
  border-top-color: transparent;
  border-radius: 50%;
  display: inline-block;
  animation: spin 0.8s linear infinite;
  margin-right: 0.5rem;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.loading-state {
  text-align: center;
  padding: 3rem 1rem;
  color: #64748b;
  font-size: 0.9rem;
}
</style>

