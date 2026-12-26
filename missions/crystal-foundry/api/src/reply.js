// Reads the checklist from the model's reply. A strict schema fixes the shape of the reply, but it
// cannot limit the number of items in a list. The count is checked here.
export function readSteps(content) {
  let reply;
  try {
    reply = JSON.parse(content);
  } catch {
    return { error: 'The model reply was not JSON.' };
  }
  const { steps } = reply ?? {};
  if (!Array.isArray(steps)) {
    return { error: `The reply has no "steps" list. Fields in the reply: ${Object.keys(reply ?? {}).join(', ') || 'none'}.` };
  }
  if (steps.length < 3 || steps.length > 5 || steps.some(step => typeof step !== 'string' || !step.trim())) {
    return { error: 'Expected 3 to 5 nonempty steps.' };
  }
  return { steps };
}
