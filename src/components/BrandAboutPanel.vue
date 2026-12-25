<script setup lang="ts">
import { FlashOutline } from '@vicons/ionicons5'
import { NIcon } from 'naive-ui'

defineProps<{
  hint?: string
  subHint?: string
  fill?: boolean
}>()
</script>

<template>
  <div class="brand-about" :class="{ fill }">
    <div class="brand">
      <div class="brand-logo">
        <NIcon size="28">
          <FlashOutline />
        </NIcon>
      </div>
      <span class="brand-name">Xboard</span>
    </div>
    <div v-if="hint || subHint" class="hint-block">
      <p v-if="hint" class="page-hint">{{ hint }}</p>
      <p v-if="subHint" class="page-sub-hint">{{ subHint }}</p>
    </div>
  </div>
</template>

<style scoped>
.brand-about {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 28px;
  padding: 40px 24px;
  background: var(--xb-surface);
  color: var(--n-text-color-2, #6b7280);
  text-align: center;
}

.brand-about.fill {
  flex: 1 1 0;
  min-height: 0;
  border-radius: 12px;
  border: 1px solid var(--n-border-color, rgba(0, 0, 0, 0.12));
}

.brand {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}

.brand-logo {
  width: 64px;
  height: 64px;
  border-radius: 16px;
  background: var(--xb-primary);
  color: var(--xb-on-primary);
  display: flex;
  align-items: center;
  justify-content: center;
}

.brand-logo :deep(.n-icon) {
  color: var(--xb-on-primary) !important;
}

.brand-name {
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.5px;
  color: var(--n-text-color, #111111);
}

.hint-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 4px;
  padding-top: 20px;
  border-top: 1px solid var(--n-border-color, rgba(0, 0, 0, 0.06));
  width: min(100%, 360px);
}

.page-hint {
  font-size: 14px;
  color: var(--n-text-color-2, #6b7280);
}

.page-sub-hint {
  font-size: 13px;
  color: var(--n-primary-color, #111111);
  opacity: 0.85;
}
</style>
