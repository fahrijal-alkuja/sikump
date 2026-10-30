<!-- app/components/kepegawaian/StatusChangeModal.vue -->
<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{
  show: boolean
  employee: {
    nik: string
    nama: string
    status_aktif: string
    type?: string
  } | null
}>()

const emit = defineEmits(['close', 'success'])

const statusAktif = ref('1')
const nomorSk = ref('')
const tmt = ref('')
const keterangan = ref('')
const skFile = ref<HTMLInputElement | null>(null)
const loading = ref(false)
const errorMessage = ref('')

const statusOptions = [
  { value: '1', label: 'Aktif', badge: 'bg-emerald-100 text-emerald-800' },
  { value: '0', label: 'Non-Aktif / Keluar', badge: 'bg-rose-100 text-rose-800' },
  { value: '2', label: 'Tugas Belajar', badge: 'bg-blue-100 text-blue-800' },
  { value: '3', label: 'Izin Belajar', badge: 'bg-indigo-100 text-indigo-800' },
  { value: '4', label: 'Cuti', badge: 'bg-amber-100 text-amber-800' }
]

watch(
  () => props.show,
  (val) => {
    if (val && props.employee) {
      statusAktif.value = String(props.employee.status_aktif || '1')
      nomorSk.value = ''
      tmt.value = ''
      keterangan.value = ''
      errorMessage.value = ''
      if (skFile.value) skFile.value.value = ''
    }
  }
)

const handleSubmit = async () => {
  if (!props.employee) return
  loading.value = true
  errorMessage.value = ''

  try {
    const formData = new FormData()
    formData.append('status_aktif', statusAktif.value)
    if (nomorSk.value) formData.append('nomor_sk', nomorSk.value)
    if (tmt.value) formData.append('tmt', tmt.value)
    if (keterangan.value) formData.append('keterangan', keterangan.value)

    if (skFile.value?.files?.[0]) {
      formData.append('upload_sk', skFile.value.files[0])
    }

    const res = await $fetch<any>(`/api/kepegawaian/${props.employee.nik}/status`, {
      method: 'PATCH',
      body: formData
    })

    if (res.success) {
      emit('success', res.message)
      emit('close')
    } else {
      errorMessage.value = res.message || 'Gagal mengubah status.'
    }
  } catch (err: any) {
    errorMessage.value = err?.data?.message || err?.message || 'Terjadi kesalahan sistem'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div v-if="show && employee" class="status-modal-overlay" @click.self="$emit('close')">
    <div class="status-modal-card">
      <div class="modal-header">
        <div>
          <h3 class="modal-title">Ubah Status Keaktifan</h3>
          <p class="modal-subtitle">{{ employee.nama }} ({{ employee.nik }})</p>
        </div>
        <button class="btn-close" @click="$emit('close')">✕</button>
      </div>

      <form @submit.prevent="handleSubmit" class="modal-body">
        <div v-if="errorMessage" class="error-banner">
          {{ errorMessage }}
        </div>

        <div class="form-group">
          <label class="form-label">Status Keaktifan Baru <span class="text-rose-500">*</span></label>
          <div class="status-options-grid">
            <label 
              v-for="opt in statusOptions" 
              :key="opt.value"
              class="status-radio-card"
              :class="{ selected: statusAktif === opt.value }"
            >
              <input 
                type="radio" 
                name="status_aktif" 
                :value="opt.value" 
                v-model="statusAktif" 
                class="hidden-radio"
              />
              <span class="status-indicator"></span>
              <span class="status-text">{{ opt.label }}</span>
            </label>
          </div>
        </div>

        <div class="sk-accordion-box">
          <div class="box-note">
            <span class="info-icon">💡</span>
            <span>Perubahan status dapat langsung disimpan. Jika ada SK resmi atau surat tugas/cuti/mutasi, lampirkan data pendukung di bawah ini.</span>
          </div>

          <div class="form-group mt-3">
            <label class="form-label">Nomor Dokumen SK / Surat (Opsional)</label>
            <input 
              v-model="nomorSk" 
              type="text" 
              placeholder="Contoh: 04/KPTs/05/2026 atau No. Surat Izin" 
              class="lux-input"
            />
          </div>

          <div class="grid-2-col">
            <div class="form-group">
              <label class="form-label">TMT / Tgl Efektif (Opsional)</label>
              <input 
                v-model="tmt" 
                type="date" 
                class="lux-input"
              />
            </div>
            <div class="form-group">
              <label class="form-label">Upload Berkas SK (PDF/JPG, Opsional)</label>
              <input 
                ref="skFile" 
                type="file" 
                accept=".pdf,.jpg,.jpeg,.png" 
                class="lux-file-input"
              />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Keterangan / Alasan (Opsional)</label>
            <input 
              v-model="keterangan" 
              type="text" 
              placeholder="Contoh: SK Rektor Pengaktifan Kembali / Cuti Melahirkan" 
              class="lux-input"
            />
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn-cancel" @click="$emit('close')">Batal</button>
          <button type="submit" class="btn-save" :disabled="loading">
            <span v-if="loading" class="spinner-small"></span>
            <span v-else>Simpan Perubahan Status</span>
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.status-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.65);
  backdrop-filter: blur(6px);
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  animation: fadeIn 0.2s ease-out;
}

.status-modal-card {
  background: white;
  border-radius: 20px;
  max-width: 540px;
  width: 100%;
  box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.25);
  overflow: hidden;
  animation: popIn 0.25s cubic-bezier(0.16, 1, 0.3, 1);
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: 1.5rem 1.75rem 1.25rem;
  border-bottom: 1px solid #f1f5f9;
}

.modal-title {
  font-size: 1.25rem;
  font-weight: 800;
  color: #0f172a;
  margin: 0;
}

.modal-subtitle {
  font-size: 0.85rem;
  color: #64748b;
  margin-top: 0.25rem;
}

.btn-close {
  background: transparent;
  border: none;
  font-size: 1.25rem;
  color: #94a3b8;
  cursor: pointer;
  padding: 0.25rem;
  line-height: 1;
  transition: color 0.15s;
}

.btn-close:hover {
  color: #0f172a;
}

.modal-body {
  padding: 1.5rem 1.75rem;
}

.error-banner {
  background: #fef2f2;
  border: 1px solid #fee2e2;
  color: #ef4444;
  padding: 0.75rem 1rem;
  border-radius: 10px;
  font-size: 0.85rem;
  margin-bottom: 1.25rem;
}

.form-group {
  margin-bottom: 1rem;
}

.form-label {
  display: block;
  font-size: 0.825rem;
  font-weight: 700;
  color: #334155;
  margin-bottom: 0.4rem;
}

.status-options-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.65rem;
}

.status-radio-card {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  padding: 0.65rem 0.85rem;
  border-radius: 10px;
  border: 1.5px solid #e2e8f0;
  cursor: pointer;
  background: #f8fafc;
  transition: all 0.15s;
}

.status-radio-card:hover {
  border-color: #cbd5e1;
  background: #ffffff;
}

.status-radio-card.selected {
  border-color: #4f46e5;
  background: rgba(79, 70, 229, 0.05);
}

.hidden-radio {
  display: none;
}

.status-indicator {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid #cbd5e1;
  display: inline-block;
  transition: all 0.15s;
}

.status-radio-card.selected .status-indicator {
  border-color: #4f46e5;
  background: #4f46e5;
  box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.2);
}

.status-text {
  font-size: 0.825rem;
  font-weight: 700;
  color: #1e293b;
}

.sk-accordion-box {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 1rem 1.15rem;
  margin-top: 1.25rem;
}

.box-note {
  display: flex;
  gap: 0.5rem;
  font-size: 0.775rem;
  color: #475569;
  line-height: 1.4;
  margin-bottom: 0.75rem;
}

.grid-2-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
}

.lux-input {
  width: 100%;
  padding: 0.55rem 0.85rem;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  font-size: 0.85rem;
  background: white;
  outline: none;
  transition: border-color 0.15s;
}

.lux-input:focus {
  border-color: #4f46e5;
}

.lux-file-input {
  width: 100%;
  font-size: 0.8rem;
  color: #475569;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 1.5rem;
  padding-top: 1.25rem;
  border-top: 1px solid #f1f5f9;
}

.btn-cancel {
  padding: 0.65rem 1.25rem;
  border-radius: 10px;
  border: 1px solid #cbd5e1;
  background: white;
  color: #64748b;
  font-size: 0.85rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s;
}

.btn-cancel:hover {
  background: #f8fafc;
  color: #334155;
}

.btn-save {
  padding: 0.65rem 1.35rem;
  border-radius: 10px;
  border: none;
  background: linear-gradient(135deg, #4f46e5, #4338ca);
  color: white;
  font-size: 0.85rem;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(79, 70, 229, 0.25);
  transition: all 0.15s;
}

.btn-save:hover:not(:disabled) {
  opacity: 0.95;
  transform: translateY(-1px);
}

.btn-save:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.spinner-small {
  width: 16px;
  height: 16px;
  border: 2px solid #ffffff;
  border-top-color: transparent;
  border-radius: 50%;
  display: inline-block;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

@keyframes fadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes popIn {
  from { opacity: 0; transform: scale(0.95); }
  to { opacity: 1; transform: scale(1); }
}
</style>

