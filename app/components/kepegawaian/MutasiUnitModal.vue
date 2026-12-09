<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{
  show: boolean
  employee: { nik: string; nama: string; unit?: string; id_biro?: string } | null
  bureaus: Array<{ id: string; nama: string }>
}>()

const emit = defineEmits(['close', 'success'])

const loading = ref(false)
const errorMsg = ref('')
const skFile = ref<HTMLInputElement | null>(null)

const form = ref({
  id_biro_baru: '',
  no_sk: '',
  tmt: new Date().toISOString().slice(0, 10),
  tanggal_sk: new Date().toISOString().slice(0, 10)
})

watch(() => props.show, (val) => {
  if (val) {
    errorMsg.value = ''
    form.value = {
      id_biro_baru: '',
      no_sk: '',
      tmt: new Date().toISOString().slice(0, 10),
      tanggal_sk: new Date().toISOString().slice(0, 10)
    }
    if (skFile.value) skFile.value.value = ''
  }
})

const handleSubmit = async () => {
  if (!props.employee?.nik) return
  if (!form.value.id_biro_baru) {
    errorMsg.value = 'Unit / Biro tujuan wajib dipilih.'
    return
  }
  if (props.employee.id_biro && form.value.id_biro_baru === props.employee.id_biro) {
    errorMsg.value = 'Unit / Biro tujuan harus berbeda dengan unit saat ini.'
    return
  }

  loading.value = true
  errorMsg.value = ''
  try {
    const fd = new FormData()
    fd.append('id_biro_baru', form.value.id_biro_baru)
    fd.append('no_sk', form.value.no_sk)
    fd.append('tmt', form.value.tmt)
    fd.append('tanggal_sk', form.value.tanggal_sk)
    if (skFile.value?.files?.[0]) {
      fd.append('upload_sk', skFile.value.files[0])
    }

    const res = await $fetch<any>(`/api/kepegawaian/${props.employee.nik}/mutasi`, {
      method: 'POST',
      body: fd
    })

    if (res.success) {
      emit('success', res.message || 'Mutasi unit berhasil disimpan')
      emit('close')
    } else {
      errorMsg.value = res.message || 'Gagal memproses mutasi'
    }
  } catch (err: any) {
    errorMsg.value = err?.data?.statusMessage || err?.data?.message || 'Gagal menghubungi server'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show && employee" class="mutasi-overlay" @click.self="emit('close')">
      <div class="mutasi-card">
        <div class="modal-header">
          <div>
            <h3>Mutasi / Rotasi Unit Kerja</h3>
            <p class="modal-subtitle">
              {{ employee.nama }} ({{ employee.nik }})
            </p>
          </div>
          <button type="button" class="btn-close" aria-label="Tutup" @click="emit('close')">&times;</button>
        </div>

        <form @submit.prevent="handleSubmit" class="modal-body">
          <div class="current-unit-banner">
            <span class="banner-lbl">Unit Saat Ini</span>
            <strong class="banner-val">{{ employee.unit || 'Belum Ditetapkan' }}</strong>
          </div>

          <div v-if="errorMsg" class="error-banner">⚠️ {{ errorMsg }}</div>

          <div class="form-grid">
            <div class="form-group full">
              <label>Unit / Biro Tujuan *</label>
              <select v-model="form.id_biro_baru" class="glass-input" required>
                <option value="">-- Pilih Unit / Biro Tujuan --</option>
                <option
                  v-for="b in bureaus"
                  :key="b.id"
                  :value="b.id"
                  :disabled="b.id === employee.id_biro"
                >
                  {{ b.nama }} {{ b.id === employee.id_biro ? '(Unit Saat Ini)' : '' }}
                </option>
              </select>
            </div>

            <div class="form-group">
              <label>TMT Mutasi *</label>
              <input v-model="form.tmt" type="date" class="glass-input" required />
            </div>

            <div class="form-group">
              <label>Tanggal SK</label>
              <input v-model="form.tanggal_sk" type="date" class="glass-input" />
            </div>

            <div class="form-group full">
              <label>Nomor SK Mutasi (Opsional)</label>
              <input v-model="form.no_sk" type="text" class="glass-input" placeholder="Contoh: 045/SK-YKK/XII/2026" />
            </div>

            <div class="form-group full">
              <label>Upload Berkas SK Mutasi (Opsional - PDF/JPG)</label>
              <input ref="skFile" type="file" class="glass-input" accept=".pdf,.jpg,.jpeg,.png" />
            </div>
          </div>

          <div class="modal-footer">
            <button type="button" class="btn-cancel" @click="emit('close')">Batal</button>
            <button type="submit" class="btn-submit" :disabled="loading">
              <span v-if="loading" class="spinner-small"></span>
              <span v-else>Simpan Mutasi Unit</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.mutasi-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.58);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.25rem;
  z-index: 9999;
}

.mutasi-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 20px;
  width: 100%;
  max-width: 560px;
  box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.25);
  overflow: hidden;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: 1.4rem 1.75rem 1.15rem;
  border-bottom: 1px solid #f1f5f9;
}

.modal-header h3 {
  margin: 0;
  font-size: 1.2rem;
  font-weight: 800;
  color: #0f172a;
}

.modal-subtitle {
  margin: 0.25rem 0 0;
  font-size: 0.84rem;
  color: #64748b;
}

.btn-close {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #64748b;
  font-size: 1.3rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.btn-close:hover {
  background: #f1f5f9;
  color: #0f172a;
}

.modal-body {
  padding: 1.5rem 1.75rem;
}

.current-unit-banner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.75rem 1rem;
  background: #eef2ff;
  border: 1px solid #c7d2fe;
  border-radius: 12px;
  margin-bottom: 1.25rem;
}

.banner-lbl {
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  color: #4f46e5;
}

.banner-val {
  font-size: 0.9rem;
  color: #1e1b4b;
}

.error-banner {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
  padding: 0.75rem 1rem;
  border-radius: 10px;
  font-size: 0.84rem;
  font-weight: 600;
  margin-bottom: 1rem;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.form-group.full {
  grid-column: 1 / -1;
}

.form-group label {
  font-size: 0.72rem;
  font-weight: 700;
  color: #475569;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.modal-footer {
  margin-top: 1.5rem;
  padding-top: 1.15rem;
  border-top: 1px solid #f1f5f9;
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
}

.btn-cancel {
  background: #f1f5f9;
  color: #475569;
  border: none;
  padding: 0.7rem 1.25rem;
  border-radius: 10px;
  font-weight: 600;
  cursor: pointer;
}

.btn-cancel:hover {
  background: #e2e8f0;
}

.btn-submit {
  background: linear-gradient(135deg, #4f46e5, #4338ca);
  color: #ffffff;
  border: none;
  padding: 0.7rem 1.5rem;
  border-radius: 10px;
  font-weight: 700;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
}

.btn-submit:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

@media (max-width: 640px) {
  .form-grid { grid-template-columns: 1fr; }
}
</style>
