<script setup lang="ts">
import { ref } from 'vue'
const { showAlert, askConfirm } = useAlert()

const props = defineProps<{
  nik: string
  educationData: any[]
  isDosen?: boolean
}>()

const emit = defineEmits(['refresh'])

const getJenjangName = (id: number) => {
  const map: Record<number, string> = {
    1: 'SD', 2: 'SMP', 3: 'SMA', 4: 'S1', 5: 'S2', 6: 'S3',
    8: 'MI', 9: 'MTs', 10: 'MA',
    11: 'D1', 12: 'D2', 13: 'D3', 14: 'D4', 21: 'Profesi'
  }
  return map[Number(id)] || 'Lainnya'
}

const isFormOpen = ref(false)
const editingId = ref<number | null>(null)
const form = ref({
  id_pendidikan: 4,
  asal_pendidikan: '',
  tahun_lulus: '',
})
const fileInput = ref<HTMLInputElement | null>(null)

const loading = ref(false)

const handleEdit = (edu: any) => {
    editingId.value = edu.id
    form.value = {
        id_pendidikan: edu.id_pendidikan || 4,
        asal_pendidikan: edu.asal_pendidikan || '',
        tahun_lulus: edu.tahun_lulus || ''
    }
    isFormOpen.value = true
}

const resetForm = () => {
    isFormOpen.value = false
    editingId.value = null
    form.value = { id_pendidikan: 4, asal_pendidikan: '', tahun_lulus: '' }
}

const handleSubmit = async () => {
  loading.value = true
  try {
    const formData = new FormData()
    formData.append('nik', props.nik)
    formData.append('id_pendidikan', form.value.id_pendidikan.toString())
    formData.append('asal_pendidikan', form.value.asal_pendidikan)
    formData.append('tahun_lulus', form.value.tahun_lulus)
    
    if (fileInput.value?.files?.[0]) {
      formData.append('upload_ijazah', fileInput.value.files[0])
    }

    const url = editingId.value 
        ? `/api/kepegawaian/riwayat/riwayat_pendidikan/${editingId.value}`
        : `/api/kepegawaian/riwayat/riwayat_pendidikan`
    
    const method = editingId.value ? 'PUT' : 'POST'

    // @ts-ignore
    const response = await $fetch<any>(url, {
      method,
      body: formData
    })

    if (response.success) {
      showAlert(`Riwayat pendidikan berhasil ${editingId.value ? 'diperbarui' : 'ditambahkan'}`, 'success')
      resetForm()
      emit('refresh')
    }
  } catch (e) {
    showAlert('Gagal memproses data', 'error')
  } finally {
    loading.value = false
  }
}

const handleDelete = (id: number) => {
  askConfirm(
    'Hapus Pendidikan',
    'Yakin ingin menghapus riwayat pendidikan ini?',
    async () => {
      try {
        // @ts-ignore
        const response = await $fetch<any>(`/api/kepegawaian/riwayat/riwayat_pendidikan/${id}`, {
          method: 'DELETE'
        })
        if (response.success) {
          showAlert('Data dihapus', 'info')
          emit('refresh')
        }
      } catch (e) {
        showAlert('Gagal menghapus data', 'error')
      }
    }
  )
}

const preview = ref({ show: false, url: '', title: '' })
const openPreview = (url: string, title: string) => {
  preview.value = { show: true, url, title }
}

const isSyncing = ref(false)
const handleSyncSister = async () => {
  if (!props.nik) return
  isSyncing.value = true
  try {
    const res = await $fetch<any>('/api/kepegawaian/sister/sync', {
      method: 'POST',
      body: { nik: props.nik }
    })
    if (res.success) {
      showAlert(res.message || 'Riwayat pendidikan berhasil disinkronkan dari SISTER Dikti!', 'success')
      emit('refresh')
    }
  } catch (err: any) {
    showAlert(err?.data?.message || err?.message || 'Gagal menyinkronkan data dari SISTER Dikti', 'error')
  } finally {
    isSyncing.value = false
  }
}
</script>

<template>
  <div class="education-section">
    <KepegawaianDocumentPreview 
      :show="preview.show" 
      :title="preview.title" 
      :file-url="preview.url" 
      @close="preview.show = false" 
    />
    <div class="section-header">
      <div class="header-title-box">
        <h3>Riwayat Pendidikan</h3>
      </div>
      <div class="header-actions">
        <button 
          v-if="isDosen"
          @click="handleSyncSister" 
          :disabled="isSyncing" 
          class="btn-sister-sync"
          title="Tarik & sinkronkan data pendidikan langsung dari SISTER Dikti"
        >
          <span v-if="isSyncing" class="spinner-small"></span>
          <span v-else>🏛️</span>
          {{ isSyncing ? 'Menyinkronkan...' : 'Sinkron SISTER' }}
        </button>
        <button @click="isFormOpen ? resetForm() : (isFormOpen = true)" class="btn-edit">
          {{ isFormOpen ? 'Batal' : '+ Tambah Pendidikan' }}
        </button>
      </div>
    </div>

    <div v-if="isFormOpen" class="form-container glass-card mb-6">
      <form @submit.prevent="handleSubmit" class="premium-form">
        <div class="form-grid">
          <div class="form-group">
            <label>Jenjang</label>
            <select v-model="form.id_pendidikan" class="glass-input">
              <option :value="1">SD - Sekolah Dasar</option>
              <option :value="8">MI - Madrasah Ibtidaiyah</option>
              <option :value="2">SMP - Sekolah Menengah Pertama</option>
              <option :value="9">MTs - Madrasah Tsanawiyah</option>
              <option :value="3">SMA / SMK - Sekolah Menengah Atas</option>
              <option :value="10">MA - Madrasah Aliyah</option>
              <option :value="11">D1 - Diploma I</option>
              <option :value="12">D2 - Diploma II</option>
              <option :value="13">D3 - Diploma III</option>
              <option :value="14">D4 - Diploma IV</option>
              <option :value="4">S1 - Sarjana</option>
              <option :value="21">Profesi - Pendidikan Profesi</option>
              <option :value="5">S2 - Magister</option>
              <option :value="6">S3 - Doktor</option>
            </select>
          </div>
          <div class="form-group">
            <label>Asal Pendidikan</label>
            <input v-model="form.asal_pendidikan" type="text" class="glass-input" placeholder="Nama Universitas / Sekolah" required />
          </div>
          <div class="form-group">
            <label>Tahun Lulus</label>
            <input v-model="form.tahun_lulus" type="number" min="1950" max="2100" class="glass-input" placeholder="Tahun" required />
          </div>
          <div class="form-group">
            <label>Upload Ijazah (PDF/JPG)</label>
            <input type="file" ref="fileInput" class="glass-input" accept=".jpg,.jpeg,.png,.pdf" />
          </div>
        </div>
        <div class="form-footer">
          <button type="submit" :disabled="loading" class="btn-primary-lux">
            <span v-if="!loading">{{ editingId ? 'Perbarui Pendidikan' : 'Simpan Pendidikan' }}</span>
            <div v-else class="spinner-small"></div>
          </button>
        </div>
      </form>
    </div>

    <table class="premium-table">
      <thead>
        <tr>
          <th>Jenjang</th>
          <th>Asal Pendidikan</th>
          <th>Tahun Lulus</th>
          <th>Aksi</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="edu in educationData" :key="edu.id">
          <td>{{ getJenjangName(edu.id_pendidikan) }}</td>
          <td>{{ edu.asal_pendidikan }}</td>
          <td>{{ edu.tahun_lulus }}</td>
          <td class="table-actions">
            <button 
              v-if="edu.upload_ijazah" 
              @click="openPreview(`/assets/ijazah/${edu.upload_ijazah}`, `Ijazah ${edu.asal_pendidikan}`)" 
              class="btn-icon-view"
              title="Lihat Ijazah"
            >
              📄
            </button>
            <button @click="handleEdit(edu)" class="btn-edit-icon" title="Edit">✏️</button>
            <button @click="handleDelete(edu.id)" class="btn-del-icon" title="Hapus">&times;</button>
          </td>
        </tr>
        <tr v-if="educationData.length === 0">
          <td colspan="4" class="text-center text-muted">Belum ada riwayat pendidikan</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.section-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 2rem; }
.header-actions { display: flex; align-items: center; gap: 0.75rem; }
.btn-sister-sync {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%);
  color: #fff;
  border: none;
  padding: 0.55rem 1.15rem;
  border-radius: 0.5rem;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
  box-shadow: 0 2px 6px rgba(124, 58, 237, 0.25);
}
.btn-sister-sync:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(124, 58, 237, 0.35);
}
.btn-sister-sync:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.spinner-small {
  width: 13px;
  height: 13px;
  border: 2px solid rgba(255, 255, 255, 0.3);
  border-top-color: #fff;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to { transform: rotate(360deg); }
}
.btn-edit { background: var(--primary); border: none; color: white; padding: 0.5rem 1rem; border-radius: 0.5rem; cursor: pointer; font-weight: 600; }
.form-container { background: rgba(255,255,255,0.03); border: 1px solid var(--glass-border); padding: 2rem; border-radius: 16px; margin-bottom: 2.5rem; animation: slideDown 0.3s ease-out; }
.form-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 2rem; }
.form-group label { display: block; font-size: 0.8rem; color: var(--text-muted); margin-bottom: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; }
.glass-input { background: rgba(255,255,255,0.8); border: 1px solid var(--glass-border); color: #1e293b; padding: 1rem; border-radius: 10px; width: 100%; outline: none; transition: all 0.2s; }
.form-footer { margin-top: 2rem; display: flex; justify-content: flex-end; }
.premium-table { width: 100%; border-collapse: separate; border-spacing: 0 0.5rem; }
.premium-table th { text-align: left; padding: 1rem; color: #64748b; font-size: 0.75rem; font-weight: 800; text-transform: uppercase; border-bottom: 2px solid #f1f5f9; }
.premium-table td { padding: 1.25rem 1rem; background: white; border-top: 1px solid #f1f5f9; border-bottom: 1px solid #f1f5f9; }
.premium-table td:first-child { border-left: 1px solid #f1f5f9; border-top-left-radius: 12px; border-bottom-left-radius: 12px; font-weight: 800; color: #1e293b; }
.premium-table td:last-child { border-right: 1px solid #f1f5f9; border-top-right-radius: 12px; border-bottom-right-radius: 12px; }

.table-actions { display: flex; gap: 0.75rem; align-items: center; }
.btn-icon-view { background: none; border: none; font-size: 1.2rem; cursor: pointer; filter: grayscale(1); transition: 0.2s; }
.btn-icon-view:hover { filter: grayscale(0); transform: scale(1.1); }
.btn-edit-icon, .btn-del-icon { background: none; border: none; cursor: pointer; font-size: 1.1rem; }
.btn-del-icon { color: #ef4444; font-size: 1.4rem; }

@keyframes slideDown { from { opacity: 0; transform: translateY(-10px); } to { opacity: 1; transform: translateY(0); } }
</style>
