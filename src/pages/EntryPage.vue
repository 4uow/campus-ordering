<script setup lang="ts">
import { ArrowRight, PanelsTopLeft, Utensils } from 'lucide-vue-next'
</script>
<template>
  <section class="entry-page">
    <div class="entry-feature">
      <img src="/food/bibimbap.webp" alt="石锅拌饭" />
      <div class="entry-copy">
        <span class="feature-tag"><Utensils :size="15" /> 学生点单</span>
        <h1>校园预点单</h1>
        <p>选好餐品和取餐时间，凭取餐号到档口领取。</p>
        <RouterLink class="hero-cta" to="/menu">浏览今日菜单 <ArrowRight :size="16" /></RouterLink>
      </div>
    </div>
    <RouterLink class="staff-entry" to="/kitchen"
      ><PanelsTopLeft />
      <div>
        <h2>档口工作台</h2>
        <p>查看来单、更新出餐进度和菜品供应。</p>
      </div>
      <ArrowRight
    /></RouterLink>
  </section>
</template>
