import { TableClient } from '@azure/data-tables';
import { credential } from './foundry.js';

// App Service validates the token and supplies these claims. The API requires delegated access.
export function allowedCaller(headers) {
  const learner = process.env.ROOM_LEARNER_ID;
  if (!learner || headers.get('x-ms-client-principal-id')?.toLowerCase() !== learner.toLowerCase()) return false;
  const raw = headers.get('x-ms-client-principal');
  if (!raw) return false;
  let user;
  try {
    user = JSON.parse(Buffer.from(raw, 'base64').toString());
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
  return user?.auth_typ === 'aad' && Array.isArray(user.claims) && user.claims.some(({ typ, val }) =>
    ['scp', 'http://schemas.microsoft.com/identity/claims/scope'].includes(typ) && val.split(' ').includes('Steps.Generate'));
}

// A conditional write reserves the attempt before inference, even across scaled-out workers.
export async function reserveAttempt(table = new TableClient(process.env.ROOM_TABLE_URL, 'RoomUsage', credential), now = Date.now()) {
  const limit = Number(process.env.ROOM_REQUEST_LIMIT);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid request allowance.');
  const key = { partitionKey: 'room', rowKey: 'attempts' };
  let current;
  try {
    current = await table.getEntity(key.partitionKey, key.rowKey);
  } catch (error) {
    if (error.statusCode !== 404) throw error;
  }
  if (current && current.count >= limit) return 'The lab request allowance is used up. Continue in practice.';
  if (current && now - Number(current.last) < 10000) return 'Wait ten seconds before trying again.';
  const next = { ...key, count: (current?.count ?? 0) + 1, last: String(now) };
  try {
    if (current) await table.updateEntity(next, 'Replace', { etag: current.etag });
    else await table.createEntity(next);
  } catch (error) {
    if ([409, 412].includes(error.statusCode)) return 'Another request is in progress. Wait ten seconds.';
    throw error;
  }
}
