import type { ActionResult } from './types'
import type { Translate } from './i18n'
import type { ToastApi } from './components/Toast'

/** ERROR_ACCESS_DENIED: nearly always means the engine is not elevated. */
const ERROR_ACCESS_DENIED = 5

/** The text shown for a failed action, with a hint when elevation would help. */
export function failureText(result: ActionResult, t: Translate): string {
  const message = result.message ?? t('common.error')

  return result.code === ERROR_ACCESS_DENIED ? `${message} ${t('common.needsElevation')}` : message
}

/**
 * Reports an action result as a toast. Resolves to whether it succeeded, so
 * callers can follow up (e.g. refresh the list).
 */
export async function reportAction(
  request: () => Promise<ActionResult>,
  successMessage: string,
  toast: ToastApi,
  t: Translate,
): Promise<boolean> {
  let result: ActionResult

  try {
    result = await request()
  } catch (cause) {
    toast.failure(cause)
    return false
  }

  if (result.ok) toast.success(successMessage)
  else toast.error(failureText(result, t))

  return result.ok
}
