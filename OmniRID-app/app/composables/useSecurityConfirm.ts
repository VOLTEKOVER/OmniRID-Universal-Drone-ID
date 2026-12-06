export const useSecurityConfirm = () => {
  const isOpen = useState<boolean>('omnirid-security-confirm-open', () => false)
  const pendingPayload = useState<unknown>('omnirid-security-confirm-payload', () => null)
  const pendingResolve = useState<((v: boolean) => void) | null>('omnirid-security-confirm-resolve', () => null)
  const message = useState<string>('omnirid-security-confirm-msg', () => '')

  const confirm = (msg: string, payload?: unknown) => {
    // Never leave an earlier caller waiting forever if a second confirmation
    // is requested before the first one is answered.
    const previous = pendingResolve.value
    if (previous) previous(false)
    return new Promise<boolean>((resolve) => {
      message.value = msg
      pendingPayload.value = payload ?? null
      pendingResolve.value = resolve
      isOpen.value = true
    })
  }

  const accept = () => {
    const r = pendingResolve.value
    isOpen.value = false
    pendingResolve.value = null
    pendingPayload.value = null
    if (r) r(true)
  }

  const cancel = () => {
    const r = pendingResolve.value
    isOpen.value = false
    pendingResolve.value = null
    pendingPayload.value = null
    if (r) r(false)
  }

  return { isOpen, message, confirm, accept, cancel }
}
