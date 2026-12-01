export type SendDecision = 'send' | 'open-providers' | 'open-model-menu'

// Decided before the draft is cleared or anything is saved, so a missing model never loses a message.
export function decideSend(
  selectedPinnedModel: unknown,
  pinnedModelCount: number,
  unavailableModelName: string | null
): SendDecision {
  if (unavailableModelName) return 'open-model-menu'
  if (selectedPinnedModel) return 'send'
  return pinnedModelCount === 0 ? 'open-providers' : 'open-model-menu'
}
