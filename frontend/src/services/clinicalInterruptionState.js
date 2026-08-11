export function canApplyConversationResponse({ requestGeneration, currentGeneration, aborted }) {
  return aborted !== true && requestGeneration === currentGeneration;
}

export function canResumeRoutineQuestions(criticalRules = []) {
  return Array.isArray(criticalRules) && criticalRules.length === 0;
}
