<script setup lang="ts">
defineProps<{
  collapsed?: boolean
}>()
</script>

<template>
  <UPopover :content="{ sideOffset: 8 }">
    <UButton
      color="warning"
      variant="soft"
      :block="!collapsed"
      :square="collapsed"
      icon="i-lucide-coffee"
      aria-label="Support the project"
      title="Support the project"
    >
      <span v-if="!collapsed">Offer a coffee</span>
    </UButton>
    <template #content>
      <div class="w-[22rem] max-w-[calc(100vw-2rem)] space-y-3 p-3">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-coffee" class="size-5 text-warning" aria-hidden="true" />
          <p class="text-sm font-semibold text-highlighted">
            Support OmniRID
          </p>
        </div>
        <p class="text-xs leading-5 text-muted">
          OmniRID is an open-source Remote ID project. If it helps your flights, you can offer a coffee through GitHub Sponsors or star the repository to help other pilots find it.
        </p>
        <div class="grid gap-1">
          <UButton
            to="https://github.com/sponsors/VOLTEKOVER"
            target="_blank"
            rel="noopener noreferrer"
            color="warning"
            variant="soft"
            block
            icon="i-lucide-heart-handshake"
          >
            GitHub Sponsors
          </UButton>
          <UButton
            to="https://github.com/VOLTEKOVER/OmniRID-Universal-Drone-ID"
            target="_blank"
            rel="noopener noreferrer"
            color="neutral"
            variant="ghost"
            block
            icon="i-simple-icons-github"
          >
            Star on GitHub
          </UButton>
        </div>
        <p class="text-[10px] leading-4 text-muted">
          Donations are optional and never unlock flight features or change the safety notices.
        </p>
      </div>
    </template>
  </UPopover>
</template>
