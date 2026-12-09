<script setup lang="ts">
const props = defineProps<{
  show: boolean
  title: string
  fileUrl: string
}>()

const emit = defineEmits(['close'])

const safeFileUrl = computed(() => {
  if (!props.fileUrl) return ''
  const lastSlash = props.fileUrl.lastIndexOf('/')
  if (lastSlash === -1) return encodeURIComponent(props.fileUrl)
  const dir = props.fileUrl.slice(0, lastSlash + 1)
  const filename = props.fileUrl.slice(lastSlash + 1)
  try {
    return dir + encodeURIComponent(decodeURIComponent(filename))
  } catch {
    return dir + encodeURIComponent(filename)
  }
})

const isImage = computed(() => {
  const ext = props.fileUrl.split('.').pop()?.toLowerCase()
  return ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext || '')
})

const isPdf = computed(() => {
  return props.fileUrl.toLowerCase().endsWith('.pdf')
})
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="modal-overlay" @click="emit('close')">
      <div class="modal-card glass-card" @click.stop>
        <div class="modal-header">
          <h3 class="modal-title">{{ title }}</h3>
          <div class="header-tools">
            <a :href="safeFileUrl" target="_blank" rel="noopener" class="btn-open-tab">Buka di Tab Baru ↗</a>
            <button type="button" class="btn-close" aria-label="Tutup pratinjau" @click="emit('close')">&times;</button>
          </div>
        </div>
        <div class="modal-body">
          <div v-if="isImage" class="preview-container">
            <img :src="safeFileUrl" alt="Preview" class="full-preview" />
          </div>
          <div v-else-if="isPdf" class="preview-container relative">
            <iframe :src="safeFileUrl" class="pdf-frame"></iframe>
            <div class="pdf-fallback">
               <p>Jika dokumen tidak muncul, silakan klik tombol di bawah:</p>
               <a :href="safeFileUrl" target="_blank" class="btn-fallback">Buka Dokumen di Tab Baru</a>
            </div>
          </div>
          <div v-else class="unsupported">
             <p>File ini tidak mendukung preview langsung.</p>
             <a :href="safeFileUrl" download class="btn-primary">Download File</a>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.65);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 1.25rem;
  backdrop-filter: blur(6px);
}

.modal-card {
  width: 100%;
  max-width: 1020px;
  max-height: 92vh;
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 20px;
  box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.3);
  overflow: hidden;
}

.modal-header {
  padding: 1.15rem 1.5rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  background: #ffffff;
  border-bottom: 1px solid #f1f5f9;
}

.modal-title {
  margin: 0;
  font-size: 1.1rem;
  font-weight: 800;
  color: #0f172a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-tools {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  flex-shrink: 0;
}

.btn-open-tab {
  font-size: 0.8rem;
  font-weight: 600;
  color: #4f46e5;
  background: #eef2ff;
  border: 1px solid #c7d2fe;
  padding: 0.45rem 0.85rem;
  border-radius: 8px;
  text-decoration: none;
  transition: background-color 0.15s ease;
}

.btn-open-tab:hover {
  background: #e0e7ff;
}

.btn-close {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  font-size: 1.35rem;
  line-height: 1;
  color: #64748b;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-close:hover {
  background: #f1f5f9;
  color: #0f172a;
}

.modal-body {
  flex: 1;
  overflow: auto;
  padding: 1rem;
  background: #f1f5f9;
  display: flex;
  justify-content: center;
}

.preview-container {
  width: 100%;
  height: 75vh;
  display: flex;
  justify-content: center;
  align-items: center;
}

.full-preview {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 10px;
  box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08);
}

.pdf-frame {
  width: 100%;
  height: 100%;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  position: relative;
  z-index: 2;
  background: #ffffff;
}

.pdf-fallback {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  text-align: center;
  z-index: 1;
  width: 80%;
  color: #475569;
}

.btn-fallback,
.btn-primary {
  display: inline-block;
  margin-top: 1rem;
  padding: 0.7rem 1.5rem;
  background: var(--primary);
  color: #ffffff;
  text-decoration: none;
  border-radius: 10px;
  font-weight: 700;
  font-size: 0.875rem;
  box-shadow: 0 4px 12px rgba(79, 70, 229, 0.28);
}

.unsupported {
  text-align: center;
  padding: 3rem;
  color: #475569;
}
</style>
