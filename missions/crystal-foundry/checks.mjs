export const PROJECT_NAME = 'smarttodo';
export const DEPLOYMENT_NAME = 'smarttodo-steps';

// The first model is preferred, because most subscriptions have quota for it. The second is newer.
// Check both against the retirement schedule: https://learn.microsoft.com/azure/foundry/openai/concepts/model-retirement-schedule
export const chatModels = [
  { name: 'gpt-5-mini', version: '2025-08-07', quota: 'OpenAI.GlobalStandard.gpt-5-mini' },
  { name: 'gpt-6-luna', version: '2026-09-22', quota: 'OpenAI.GlobalStandard.gpt-6-luna' },
];

export const passed = check => check.status === 'pass';
export const isOpen = (checks, id) => checks.some(check => check.id === id && passed(check));
export const isGuid = value => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);

// The built-in roles with the data action that a project's Responses API needs:
// Microsoft.CognitiveServices/accounts/AIServices/agents/write. The Cognitive Services OpenAI roles do not have it.
// ARM returns role IDs. The CLI returns the display names.
export const projectRoles = new Map([
  ['53ca6127-db72-4b80-b1b0-d745d6d5456d', 'Foundry User'],
  ['eadc314b-1a2d-4efa-be10-5d325db5065e', 'Foundry Project Manager'],
  ['c883944f-8b7b-4483-af10-35834be79c4a', 'Foundry Owner'],
  ['a97b65f3-24c7-4388-baec-2e87135dc908', 'Cognitive Services User'],
]);

// The CLI (verify.mjs) and the browser (adventure/azure.js) read Azure in different ways,
// but they use these rules, so both show the same result for the same deployment.
const inProgress = new Set(['Creating', 'Updating', 'Accepted']);

// A project needs its Foundry resource, with keys turned off. `notFound` is true when Azure shows the project,
// but Foundry could not find it for the last request. A new project can need 20 minutes before an app can use it.
export function projectStatus(account, project, notFound = false) {
  if (!account || !project) return 'missing';
  if (account.kind !== 'AIServices' || account.properties?.provisioningState !== 'Succeeded' ||
    account.properties?.disableLocalAuth !== true) return 'broken';
  const state = project.properties?.provisioningState;
  if (state !== 'Succeeded') return inProgress.has(state) ? 'waiting' : 'broken';
  return notFound ? 'waiting' : 'pass';
}

// Foundry uses 404 for a missing project and for a missing deployment. Only the code tells them apart.
export const projectNotFound = reply => reply?.foundryStatus === 404 && ['ResourceNotFound', 'NotFound'].includes(reply.foundryCode);
export const PROJECT_WAIT = 'Azure is still preparing the Foundry project. This can take 20 minutes or more after you create it. No change is needed.';
export const accessDenied = reply => [401, 403].includes(reply?.foundryStatus);

export function modelStatus(deployment) {
  const state = deployment?.properties?.provisioningState;
  if (!deployment) return 'missing';
  if (state !== 'Succeeded') return inProgress.has(state) ? 'waiting' : 'broken';
  const { model, capabilities } = deployment.properties;
  const chat = capabilities?.chatCompletion;
  if (chat !== undefined) return String(chat).toLowerCase() === 'true' ? 'pass' : 'broken';
  return chatModels.some(m => m.name === model?.name && m.version === model.version) ? 'pass' : 'broken';
}

// A role can exist before Azure applies it. Until then, Foundry denies the request.
export function roleStatus({ granted, denied }) {
  if (!granted) return 'broken';
  return denied ? 'waiting' : 'pass';
}

export function settingStatus({ endpointHost, project, deployment }, expected, account) {
  return account && endpointHost?.toLowerCase() === `${account.toLowerCase()}.services.ai.azure.com` &&
    project === expected.project && deployment === expected.deployment ? 'pass' : 'broken';
}

// The fields of a model reply that the API could not use. The result is null if the reply is not a JSON object.
export function replyFields(reply) {
  try {
    const fields = JSON.parse(reply);
    return fields && typeof fields === 'object' && !Array.isArray(fields) ? fields : null;
  } catch {
    return null;
  }
}

export function validSteps(status, body) {
  return status === 200 && String(body?.id) === '42' && Array.isArray(body.steps) &&
    body.steps.length >= 3 && body.steps.length <= 5 && body.steps.every(s => typeof s === 'string' && s.trim());
}
