<script setup lang="ts">
import { computed } from 'vue'
const { confirmState, closeConfirm } = useAlert()

const isDestructive = computed(() => {
  const title = (confirmState.value.title || '').toLowerCase()
  const msg = (confirmState.value.message || '').toLowerCase()
  return title.includes('hapus') || title.includes('delete') || msg.includes('hapus')
})

const confirmLabel = computed(() => (isDestructive.value ? 'Ya, Hapus' : 'Ya, Lanjutkan'))

const handleConfirm = () => {
  if (confirmState.value.onConfirm) confirmState.value.onConfirm()
  closeConfirm()
}
</script>

<template>
  <Teleport to="body">
    <transition name="fade">
      <div v-if="confirmState.show" class="confirm-overlay" @click.self="closeConfirm">
        <div class="confirm-card glass-card">
          <div :class="['confirm-icon-badge', isDestructive ? 'badge-danger' : 'badge-primary']">
            {{ isDestructive ? '⚠️' : '🏛️' }}
          </div>
          <h3>{{ confirmState.title || 'Konfirmasi' }}</h3>
          <p>{{ confirmState.message || 'Apakah Anda yakin ingin melanjutkan tindakan ini?' }}</p>
          
          <div class="confirm-actions">
            <button type="button" @click="closeConfirm" class="btn-cancel">Batal</button>
            <button type="button" @click="handleConfirm" :class="['btn-confirm', isDestructive ? 'is-danger' : 'is-primary']">
              {{ confirmLabel }}
            </button>
          </div>
        </div>
      </div>
    </transition>
  </Teleport>
</template>

<style scoped>
.confirm-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  z-index: 9999;
}

.confirm-card {
  width: 100%;
  max-width: 440px;
  padding: 2rem;
  text-align: center;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 20px;
  box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.25);
  animation: scaleUp 0.25s cubic-bezier(0.16, 1, 0.3, 1);
}

@keyframes scaleUp {
  from { opacity: 0; transform: scale(0.94); }
  to { opacity: 1; transform: scale(1); }
}

.confirm-icon-badge {
  width: 56px;
  height: 56px;
  border-radius: 16px;
  margin: 0 auto 1.15rem;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.65rem;
}

.badge-danger {
  background: #fef2f2;
  border: 1px solid #fecaca;
}

.badge-primary {
  background: #eef2ff;
  border: 1px solid #c7d2fe;
}

h3 {
  font-size: 1.25rem;
  font-weight: 800;
  margin-bottom: 0.75rem;
  color: #1e293b;
}

p {
  color: var(--text-muted);
  font-size: 0.95rem;
  line-height: 1.6;
  margin-bottom: 2rem;
}

.confirm-actions {
  display: flex;
  gap: 1rem;
}

.confirm-actions button {
  flex: 1;
  padding: 0.8rem;
  border-radius: 0.75rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.2s;
  border: none;
}

.btn-cancel {
  background: #f1f5f9;
  color: #64748b;
}

.btn-cancel:hover {
  background: #e2e8f0;
}

.btn-confirm.is-danger {
  background: #ef4444;
  color: #fff;
  box-shadow: 0 4px 14px rgba(239, 68, 68, 0.28);
}

.btn-confirm.is-danger:hover {
  background: #dc2626;
  transform: translateY(-1px);
}

.btn-confirm.is-primary {
  background: linear-gradient(135deg, #4f46e5, #4338ca);
  color: #fff;
  box-shadow: 0 4px 14px rgba(79, 70, 229, 0.28);
}

.btn-confirm.is-primary:hover {
  filter: brightness(1.06);
  transform: translateY(-1px);
}

.fade-enter-active, .fade-leave-active { transition: opacity 0.3s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
