<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'
const props = defineProps<{ title: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
onMounted(() => dialog.value!.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    class="sheet"
    :aria-label="props.title"
    @cancel.prevent="emit('close')"
    @click="$event.target === dialog && emit('close')"
  >
    <div class="sheet-inner">
      <div class="sheet-title">
        <h2>{{ title }}</h2>
        <button class="icon-btn" aria-label="关闭" @click="emit('close')"><X /></button>
      </div>
      <slot />
    </div>
  </dialog>
</template>
