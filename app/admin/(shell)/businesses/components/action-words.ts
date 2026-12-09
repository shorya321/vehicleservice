/** Business status actions, as the toasts name them once done. */
export type BusinessAction = 'approve' | 'reject' | 'suspend' | 'reactivate' | 'delete'

const DONE: Record<BusinessAction, string> = {
  approve: 'approved',
  reject: 'rejected',
  suspend: 'suspended',
  reactivate: 'reactivated',
  delete: 'deleted',
}

/** Past tense for a toast. Built as `${action}d` before, which read "suspendd". */
export function actionDone(action: BusinessAction): string {
  return DONE[action]
}
