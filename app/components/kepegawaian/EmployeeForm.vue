<script setup lang="ts">
import { ref, computed } from 'vue'
const props = defineProps<{
  show: boolean
}>()

const emit = defineEmits(['close', 'success'])

const form = ref({
  nik: '',
  nama: '',
  tempat_lahir: '',
  tanggal_lahir: '',
  jenis_kelamin: 'L',
  nomor_ktp: '',
  alamat: '',
  telepon: '',
  ikatan_kerja: '1' // '1' = Dosen, '2' = Tendik
})

const loading = ref(false)
const error = ref('')
const nikError = computed(() => /\s/.test(form.value.nik || '') ? 'NIK tidak boleh mengandung spasi.' : '')

const handleNikKeydown = (e: KeyboardEvent) => {
  if (e.key === ' ' || e.code === 'Space') {
    e.preventDefault()
  }
}

const handleSubmit = async () => {
  if (/\s/.test(form.value.nik || '')) {
    error.value = 'NIK tidak boleh mengandung spasi.'
    return
  }
  loading.value = true
  error.value = ''
  
  try {
    // @ts-ignore
    const response = await $fetch<any>('/api/kepegawaian', {
      method: 'POST',
      body: form.value
    })

    if (response.success) {
      emit('success')
      emit('close')
      // Reset form
      form.value = {
        nik: '',
        nama: '',
        tempat_lahir: '',
        tanggal_lahir: '',
        jenis_kelamin: 'L',
        nomor_ktp: '',
        alamat: '',
        telepon: '',
        ikatan_kerja: '1'
      }
    } else {
      error.value = response.message
    }
  } catch (e: any) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div v-if="show" class="modal-overlay" @click.self="emit('close')">
    <div class="modal-content glass-card">
      <div class="modal-header">
        <h3>Tambah Karyawan Baru</h3>
        <button @click="emit('close')" class="btn-close">&times;</button>
      </div>
      
      <form @submit.prevent="handleSubmit" class="premium-form">
        <div class="form-grid">
          <div class="form-group">
            <label>NIK</label>
            <input
              v-model="form.nik"
              type="text"
              required
              :class="['glass-input', { 'input-error': !!nikError }]"
              placeholder="Masukkan NIK (tanpa spasi)"
              pattern="^\S+$"
              title="NIK tidak boleh mengandung spasi"
              @keydown="handleNikKeydown"
            />
            <span v-if="nikError" class="field-error">{{ nikError }}</span>
          </div>
          <div class="form-group">
            <label>Nama Lengkap</label>
            <input v-model="form.nama" type="text" required class="glass-input" placeholder="Nama Lengkap" />
          </div>
          <div class="form-group">
            <label>No. KTP</label>
            <input v-model="form.nomor_ktp" type="text" class="glass-input" placeholder="No. KTP" />
          </div>
          <div class="form-group">
            <label>Jenis Kelamin</label>
            <select v-model="form.jenis_kelamin" class="glass-input">
              <option value="L">Laki-laki</option>
              <option value="P">Perempuan</option>
            </select>
          </div>
          <div class="form-group">
            <label>Tempat Lahir</label>
            <input v-model="form.tempat_lahir" type="text" class="glass-input" placeholder="Tempat Lahir" />
          </div>
          <div class="form-group">
            <label>Tanggal Lahir</label>
            <input v-model="form.tanggal_lahir" type="date" class="glass-input" />
          </div>
          <div class="form-group full-width">
            <label>Alamat</label>
            <textarea v-model="form.alamat" class="glass-input" placeholder="Alamat Lengkap"></textarea>
          </div>
          <div class="form-group">
            <label>Ikatan Kerja (Kategori)</label>
            <select v-model="form.ikatan_kerja" class="glass-input">
              <option value="1">Dosen</option>
              <option value="2">Tenaga Kependidikan (Tendik)</option>
            </select>
          </div>
          <div class="form-group">
            <label>Telepon</label>
            <input v-model="form.telepon" type="text" class="glass-input" placeholder="No. Telepon" />
          </div>
        </div>

        <div v-if="error" class="error-msg">{{ error }}</div>

        <div class="modal-footer">
          <button type="button" @click="emit('close')" class="btn-secondary">Batal</button>
          <button type="submit" :disabled="loading || !!nikError" class="btn-primary">
            {{ loading ? 'Menyimpan...' : 'Simpan Data' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.58);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.25rem;
  z-index: 1000;
}

.modal-content {
  width: 100%;
  max-width: 640px;
  max-height: 90vh;
  overflow-y: auto;
  padding: 1.75rem 2rem;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 20px;
  box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.25);
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 1.15rem;
  margin-bottom: 1.5rem;
  border-bottom: 1px solid #f1f5f9;
}

.modal-header h3 {
  margin: 0;
  font-size: 1.3rem;
  font-weight: 800;
  color: #0f172a;
}

.btn-close {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  font-size: 1.3rem;
  color: #64748b;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.btn-close:hover {
  background: #f1f5f9;
  color: #0f172a;
}

.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1.5rem;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.form-group.full-width {
  grid-column: span 2;
}

.form-group label {
  font-size: 0.875rem;
  color: var(--text-muted);
}

.glass-input {
  width: 100%;
  background: rgba(255, 255, 255, 0.9);
  border: 1px solid var(--glass-border);
  color: #1e293b;
  padding: 0.75rem;
  border-radius: 0.5rem;
  outline: none;
}

.glass-input:focus {
  border-color: var(--primary);
}

.glass-input.input-error {
  border-color: #ef4444;
  box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.2);
}

.field-error {
  color: #ef4444;
  font-size: 0.78rem;
  font-weight: 600;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 1rem;
  margin-top: 2rem;
}

.error-msg {
  color: #ef4444;
  margin-top: 1rem;
  font-size: 0.875rem;
}

.btn-primary, .btn-secondary {
  padding: 0.75rem 1.5rem;
  border-radius: 0.5rem;
  font-weight: 600;
  cursor: pointer;
}

.btn-primary {
  background: var(--primary);
  border: none;
  color: white;
}

.btn-secondary {
  background: none;
  border: 1px solid var(--glass-border);
  color: var(--text-main);
}
</style>
