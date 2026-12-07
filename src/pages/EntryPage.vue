<script setup lang="ts">
import { ArrowRight, PanelsTopLeft, Utensils } from 'lucide-vue-next'
</script>
<template>
  <section class="entry-page">
    <div class="entry-feature">
      <img src="/food/bibimbap.webp" alt="" />
      <div class="entry-copy">
        <h1>校园预点单</h1>
        <p>请选择你要进入的页面。</p>
        <div class="entry-actions">
          <a class="hero-cta" href="/menu">
            <Utensils :size="18" />我要点单
            <ArrowRight :size="16" />
          </a>
          <a class="hero-cta" href="/kitchen">
            <PanelsTopLeft :size="18" />我要接单
            <ArrowRight :size="16" />
          </a>
        </div>
      </div>
    </div>
  </section>
</template>
<style scoped>
.entry-actions {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 24px;
}

.entry-actions .hero-cta {
  margin-top: 0;
  justify-content: space-between;
  min-height: 46px;
}

.entry-actions .hero-cta svg:last-child {
  margin-left: auto;
}
</style>
