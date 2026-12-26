#!/usr/bin/env node
// Verifier for The Crystal Foundry. It checks each lock and posts the results to the room
// engine, which the scene polls.
// Triggers: the room's azd postdeploy hook, the "Check room" button or Copilot app script,
// and the engine's timer.
//
// Usage: node missions/crystal-foundry/verify.mjs [--trigger <name>] [--report <engine-url>]
//                                            [--source mock|azure] [--mock-file <path>]
//
// Both sources return the same results:
//   mock   reads the simulated Azure environment (see mock.mjs)
//   azure  reads the room's azd environment and checks Azure. Only --test-steps invokes the model.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cli } from '../../tools/cli.mjs';
import { missionLink } from '../../tools/mission-link.mjs';
import { accessDenied, modelStatus, passed, projectNotFound, projectRoles, projectStatus, PROJECT_NAME, PROJECT_WAIT, roleStatus, settingStatus, validSteps } from './checks.mjs';

const roomDir = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(roomDir, '..', '..');
const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf(name); return i === -1 ? fallback : args[i + 1]; };
const trigger = flag('--trigger', 'manual');
// Learners use the website, so most runs have no local room engine.
const engine = flag('--report', process.env.ESCAPE_ROOM_URL);
const report = engine || 'http://localhost:4321';
const source = flag('--source', 'mock');
const mockFile = flag('--mock-file', path.join(repo, '.state', 'crystal-forge-azure.json'));

const TODO_ID = '42';
// Azure renamed Azure AI User to Foundry User. Some tenants can still show the earlier name.
const ROLE_NAMES = new Set([...projectRoles.values(), 'Azure AI User']);

// ---------- mock ----------
async function fromMock() {
  const azure = JSON.parse(readFileSync(mockFile, 'utf8'));
  await new Promise((r) => setTimeout(r, 2000)); // A real check takes a few seconds.
  return (await import('./mock.mjs')).checkMock(azure);
}

// ---------- azure ----------
const firstLine = (text) => String(text ?? '').split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('WARNING')) ?? '';

// az sometimes fails once with no output right after a deployment, so it gets one retry.
function azJson(azArgs) {
  const run = () => cli('az', [...azArgs, '--subscription', connection.subscription, '--output', 'json', '--only-show-errors']);
  let r = run();
  if (!r.ok) r = run();
  if (!r.ok) return { ok: false, error: firstLine(r.error) };
  try { return { ok: true, data: JSON.parse(r.stdout || 'null') }; } catch { return { ok: false, error: 'az returned invalid JSON.' }; }
}

// The game asks for these values when the learner connects the deployment.
let connection;

function azdValues() {
  const r = cli('azd', ['env', 'get-values', '--output', 'json'], { cwd: roomDir });
  if (!r.ok) throw new Error(`Cannot read the lab on this computer. Run npm run deploy from the repository root first. (${firstLine(r.error)})`);
  const env = JSON.parse(r.stdout);
  const needed = ['AZURE_RESOURCE_GROUP', 'AZURE_SUBSCRIPTION_ID', 'AZURE_TENANT_ID', 'SMARTTODO_API_CLIENT_ID', 'FUNCTION_APP_NAME', 'FOUNDRY_ACCOUNT_NAME', 'EXPECTED_DEPLOYMENT'];
  const missing = needed.filter((k) => !env[k]);
  if (missing.length) throw new Error('This computer has no deployed lab. Run npm run deploy from the repository root first.');
  return env;
}

// az prints a failed reply as `ERROR: Reason({...})`. The API's own reply names the Foundry status.
function apiReply(text) {
  try {
    const body = JSON.parse(/\((\{.*\})\)/s.exec(text)[1]);
    if (typeof body.error === 'string') return { ...body, error: `${body.error}${body.requestId ? ` Reference: ${body.requestId}` : ''}` };
  } catch { /* Not a reply from the API. */ }
  return { error: 'Request failed. Check CLI consent, the lab account and API logs.' };
}

function callSteps(host, audience) {
  // Do not use the automatic retry for a billable operation.
  const result = cli('az', ['rest', '--method', 'post', '--url', `https://${host}/api/todos/${TODO_ID}/steps`,
    '--subscription', connection.subscription, '--resource', `api://${audience}`, '--only-show-errors', '-o', 'json']);
  if (!result.ok) return { status: 0, body: apiReply(result.error) };
  return { status: 200, body: JSON.parse(result.stdout) };
}

async function fromAzure() {
  const env = azdValues();
  connection = { tenant: env.AZURE_TENANT_ID, group: env.AZURE_RESOURCE_GROUP, subscription: env.AZURE_SUBSCRIPTION_ID };
  const context = azJson(['account', 'show', '--query', 'tenantId']);
  if (!context.ok || context.data !== connection.tenant) throw new Error('Sign in to the directory and subscription selected by azd.');
  const rg = env.AZURE_RESOURCE_GROUP;
  const account = env.FOUNDRY_ACCOUNT_NAME;
  const expected = env.EXPECTED_DEPLOYMENT;

  const acct = azJson(['cognitiveservices', 'account', 'show', '--name', account, '--resource-group', rg]);
  const exists = acct.ok && Boolean(acct.data);
  const props = acct.data?.properties ?? {};

  // Lock 1: the Foundry project that the API calls.
  const found = exists ? azJson(['cognitiveservices', 'account', 'project', 'list', '--name', account, '--resource-group', rg]) : { ok: true, data: [] };
  // Azure returns the name as <resource>/<project>.
  const projects = (found.ok ? found.data ?? [] : []).map((p) => ({ ...p, name: p.name.split('/').pop() }));
  const home = projects.find((p) => p.name === PROJECT_NAME);

  // Lock 2: the app settings the API reads.
  const site = azJson(['resource', 'show', '--resource-type', 'Microsoft.Web/sites', '--name', env.FUNCTION_APP_NAME, '--resource-group', rg]);
  const host = site.data?.properties?.defaultHostName;
  const principal = site.data?.identity?.principalId;
  if (!principal || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.azurewebsites\.net$/i.test(host)) {
    throw new Error('Check the Function App identity and hostname in this subscription.');
  }
  let health, problem;
  try {
    const res = await fetch(`https://${host}/api/health`, { redirect: 'error', signal: AbortSignal.timeout(45000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    health = await res.json();
  } catch (error) {
    problem = `Health check failed: ${error.message}`;
  }
  const settingState = settingStatus(health?.status === 'ok' ? health : {}, { project: PROJECT_NAME, deployment: expected }, props.customSubDomainName || account);
  const setting = {
    id: 'setting',
    status: settingState,
    clue: settingState === 'pass' ? undefined
      : problem || `Check the project endpoint and deployment. API project: ${health?.project || 'unset'}. API deployment: ${health?.deployment || 'unset'}.`,
  };

  // Lock 3: the role of the API's identity. The list includes roles from the resource, the group and the subscription.
  const scope = home?.id ?? acct.data?.id;
  const assignments = exists
    ? azJson(['role', 'assignment', 'list', '--assignee', principal, '--scope', scope, '--include-inherited'])
    : { ok: true, data: [] };
  const roles = assignments.ok ? (assignments.data ?? []).map((a) => a.roleDefinitionName) : [];
  const granted = roles.filter((r) => ROLE_NAMES.has(r));

  // Lock 4: the model deployment.
  const list = exists ? azJson(['cognitiveservices', 'account', 'deployment', 'list', '--name', account, '--resource-group', rg]) : { ok: true, data: [] };
  const deployments = list.ok ? (list.data ?? []) : [];
  const names = deployments.map((d) => d.name);
  const target = deployments.find((d) => d.name === expected);
  const targetState = target?.properties?.provisioningState;
  const modelState = modelStatus(target);
  const model = {
    id: 'model',
    status: modelState,
    clue: modelState === 'pass' ? undefined
      : modelState === 'waiting' ? `Deployment ${expected} is ${targetState}. Azure is still creating it. No change is needed.`
        : modelState === 'broken' ? `Deployment ${expected}: ${targetState}. Check chat capability and provisioning.`
          : `Deployments on ${account}: ${names.length ? names.join(', ') : 'none'}.\nThe room expects a chat model deployment named ${expected}.${list.ok ? '' : `\n${list.error}`}`,
  };

  // Lock 5: one real request, only when the learner asks for it and the other locks are open.
  const ready = granted.length && projectStatus(acct.data, home) === 'pass' && [setting, model].every(passed);
  const call = ready && args.includes('--test-steps') ? callSteps(host, env.SMARTTODO_API_CLIENT_ID) : null;
  const stepsOk = Boolean(call && validSteps(call.status, call.body));
  const apiError = call ? call.body?.error || 'The API did not return a valid checklist.'
    : ready ? 'Ready to test. Use SmartTodo in the mission, or run npm run verify:steps. This sends one request to your AI model.'
      : 'The other locks come first. The last test sends one request to your AI model.';
  const steps = { id: 'steps', status: stepsOk ? 'pass' : 'broken', clue: stepsOk ? undefined : apiError };

  const projectState = projectStatus(exists ? acct.data : null, home, projectNotFound(call?.body));
  const project = {
    id: 'project',
    status: projectState,
    clue: projectState === 'pass' ? undefined
      : projectState === 'waiting' ? `${PROJECT_WAIT} Run npm run verify:steps again later.`
        : !exists ? `Foundry resource ${account} in ${rg}:\n${acct.error}`
          : projectState === 'broken'
            ? `Foundry resource ${account}: kind ${acct.data.kind}, provisioning state ${props.provisioningState}, keys ${props.disableLocalAuth === true ? 'disabled' : 'enabled'}.\nProject: ${home?.properties?.provisioningState ?? 'none'}.`
            : `Projects on ${account}: ${projects.length ? projects.map((p) => p.name).join(', ') : 'none'}.\nThe API calls a project named ${PROJECT_NAME}.${found.ok ? '' : `\n${found.error}`}`,
  };

  const denied = accessDenied(call?.body);
  const roleState = roleStatus({ granted: granted.length > 0, denied });
  const role = {
    id: 'role',
    status: roleState,
    clue: roleState === 'pass' ? undefined
      : roleState === 'waiting'
        ? `Role ${granted.join(', ')} found for the API's identity.\nFoundry denied the call. A new role can take time to apply. Check the identity and the role scope before you retry.`
        : `The API's managed identity has no role that can call models in the project.${roles.length ? `\nRoles it has there: ${roles.join(', ')}.` : ''}${assignments.ok ? '' : `\n${assignments.error}`}`,
  };

  return [project, setting, role, model, steps];
}

// ---------- run ----------
const SOURCES = { mock: fromMock, azure: fromAzure };
if (!SOURCES[source]) {
  console.error(`FAIL: unknown source "${source}". Available: ${Object.keys(SOURCES).join(', ')}`);
  process.exit(2);
}

let checks;
try {
  checks = await SOURCES[source]();
} catch (error) {
  console.error(`FAIL: ${error.message}`);
  process.exit(2);
}
for (const c of checks) console.log(`${c.status.toUpperCase().padEnd(8)} ${c.id}${c.clue ? `  ${c.clue.replaceAll('\n', ' ')}` : ''}`);
try {
  const res = await fetch(`${report}/api/results`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ trigger, checks }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  console.log(`Reported to ${report} (${trigger})`);
} catch (error) {
  if (engine) console.log(`Room engine not reachable at ${report} (${error.message}). Results weren't shown in the room.`);
}
const open = checks.filter(passed).length;
console.log(open === checks.length ? 'PASS: The Crystal Foundry is open.' : `${open}/${checks.length} locks open.`);
// The closed locks are the mission, not a failed deployment. azd must not show an error for them.
const deployed = trigger === 'azd hook';
if (deployed && !open) console.log('This is the expected start. The lab is broken on purpose, and you fix it in the mission.');
if (connection) console.log(`Open your mission: ${missionLink(connection)}`);
process.exitCode = deployed || open === checks.length ? 0 : 1;
