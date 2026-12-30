<template>
  <Transition
    enter-active-class="transition duration-200 ease-out"
    enter-from-class="translate-y-3 opacity-0 sm:translate-y-2 sm:scale-[0.98]"
    enter-to-class="translate-y-0 opacity-100 sm:scale-100"
    leave-active-class="transition duration-150 ease-in"
    leave-from-class="translate-y-0 opacity-100 sm:scale-100"
    leave-to-class="translate-y-3 opacity-0 sm:translate-y-2 sm:scale-[0.98]"
  >
    <div
      v-if="canInstall && !dismissed"
      class="fixed inset-x-3 z-50 sm:inset-x-auto sm:right-4 sm:w-[22rem]"
      :style="{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }"
      role="region"
      aria-label="Install OmniRID app"
      aria-live="polite"
    >
      <div class="rounded-2xl border border-default bg-default/95 p-4 shadow-2xl backdrop-blur supports-[backdrop-filter]:bg-default/85">
        <div class="flex items-start gap-3">
          <div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
            <UIcon name="i-lucide-smartphone" class="size-5" aria-hidden="true" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold text-highlighted">
              Install OmniRID
            </p>
            <p class="mt-1 text-xs leading-5 text-muted">
              Add it to your device for faster access, fullscreen use, and offline support.
            </p>
          </div>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            square
            icon="i-lucide-x"
            aria-label="Dismiss install prompt"
            class="-mr-1 -mt-1 shrink-0"
            @click="dismiss"
          />
        </div>
        <div class="mt-4 flex items-center justify-end gap-2">
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            label="Not now"
            @click="dismiss"
          />
          <UButton
            size="sm"
            color="primary"
            icon="i-lucide-download"
            label="Install app"
            @click="onInstall"
          />
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { usePwaInstall } from '~/composables/usePwaInstall'
import { useNotifications } from '~/composables/useNotifications'

const { canInstall, install } = usePwaInstall()
const { notifyInfo } = useNotifications()
const dismissed = useState<boolean>('omnirid-pwa-install-dismissed', () => false)
if (import.meta.client) {
  try {
    dismissed.value = localStorage.getItem('omnirid-pwa-install-dismissed') === '1'
  } catch {
    // storage unavailable: keep the banner visible
  }
}

const dismiss = () => {
  dismissed.value = true
  if (import.meta.client) {
    try {
      localStorage.setItem('omnirid-pwa-install-dismissed', '1')
    } catch {
      // storage unavailable: dismissal lasts for this session only
    }
  }
}

const onInstall = async () => {
  const ok = await install()
  if (ok) {
    notifyInfo('App installed', 'OmniRID is now available as an installed app.')
    dismiss()
  }
}
</script>
