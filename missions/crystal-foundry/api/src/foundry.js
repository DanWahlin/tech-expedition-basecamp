// Calls a model through a Microsoft Foundry project with the app's managed identity.
// Foundry errors keep their status and code, so the room's clues show what a developer sees.

import { ManagedIdentityCredential } from '@azure/identity';
import replySchema from './reply-schema.json' with { type: 'json' };

export const credential = new ManagedIdentityCredential();
const SCOPE = 'https://ai.azure.com/.default';

export class FoundryError extends Error {
  constructor(status, code, message) {
    super(`Foundry returned ${status} ${code}: ${message}`);
    this.status = status;
    this.code = code;
  }
}

export function settings() {
  const [, host, project] = /^https:\/\/([a-z0-9-]+\.services\.ai\.azure\.com)\/api\/projects\/([\w-]+)\/?$/i
    .exec(process.env.FOUNDRY_PROJECT_ENDPOINT ?? '') ?? [];
  return { endpointHost: host?.toLowerCase(), project, deployment: process.env.FOUNDRY_DEPLOYMENT ?? '' };
}

async function send(request) {
  const { endpointHost, project, deployment } = settings();
  if (!endpointHost || endpointHost !== process.env.ROOM_FOUNDRY_HOST || !deployment) {
    throw new FoundryError(0, 'NotConfigured', 'Check the Foundry project endpoint and deployment.');
  }
  let token;
  try {
    token = (await credential.getToken(SCOPE)).token;
  } catch (error) {
    throw new FoundryError(0, 'CredentialUnavailable', error.message.split('\n')[0]);
  }
  const res = await fetch(`https://${endpointHost}/api/projects/${project}/openai/v1/responses`, {
    method: 'POST', redirect: 'error',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: deployment, store: false, ...request }),
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = body.error ?? {};
    throw new FoundryError(res.status, error.code ?? res.statusText, error.message ?? 'No error message.');
  }
  return body;
}

// Asks Foundry for a reply, but without any input. Foundry first checks the project, the role and the deployment,
// and then rejects the request, so the model does not run. The error tells which of them is not ready.
export async function probe() {
  try {
    await send({ input: [] });
    return { foundryStatus: 200, foundryCode: null };
  } catch (error) {
    if (!(error instanceof FoundryError) || !error.status) throw error;
    return { foundryStatus: error.status, foundryCode: error.code };
  }
}

// `messages` is a list of { role, content }. The strict schema sets the fields of the reply.
export async function respond(messages) {
  const body = await send({
    max_output_tokens: 1200,
    input: messages.map(message => ({ type: 'message', ...message })),
    text: { format: { type: 'json_schema', ...replySchema } },
  });
  const parts = (body.output ?? []).filter(item => item.type === 'message').flatMap(item => item.content);
  return parts.filter(part => part.type === 'output_text').map(part => part.text).join('');
}
