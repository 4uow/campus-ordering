<script setup lang="ts">
import { Plus, Minus } from 'lucide-vue-next'
defineProps<{ value: number; min: number; name: string }>()
const emit = defineEmits<{ change: [delta: number] }>()
</script>
<template>
  <div class="stepper" @mousedown="($event.detail > 1) && $event.preventDefault()">
    <button :disabled="value <= min" :aria-label="'减少' + name" @click="emit('change', -1)">
      <Minus />
    </button>
    <span>{{ value }}</span>
    <button :disabled="value >= 99" :aria-label="'增加' + name" @click="emit('change', 1)">
      <Plus />
    </button>
  </div>
</template>
