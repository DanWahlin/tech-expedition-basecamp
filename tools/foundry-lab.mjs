// Sets up, opens and removes a lab. `deploy` and `remove` show what they will do, then wait for approval.
// azure.yaml uses the other modes, `guard` and `inventory`. They only read Azure.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { chatModels, isGuid } from '../missions/crystal-foundry/checks.mjs';
import { cli } from './cli.mjs';
import { missionLink } from './mission-link.mjs';
import { unownedResources } from './ownership.mjs';

const room = resolve(import.meta.dirname, '../missions/crystal-foundry');
const state = resolve(import.meta.dirname, '../.state');
const args = process.argv.slice(2);
const [mode] = args;
const approved = args.includes('--yes');
const REGION = 'eastus2';
// The public ID of the SmartTodo API registration. It is not a secret.
const API_CLIENT_ID = process.env.SMARTTODO_API_CLIENT_ID || 'ecc70e8a-775f-4dfd-b830-c40f61075290';
function run(tool, args) {
  const result = cli(tool, args, { cwd: room, timeout: 60000 });
  if (!result.ok) throw new Error(`Cannot run ${tool} ${args.slice(0, 2).join(' ')}. Check the tool, sign-in and access.`);
  return result.stdout.trim();
}
const azd = (...args) => run('azd', ['env', ...args, '--no-prompt']);
const get = name => azd('get-value', name);
const az = (...args) => JSON.parse(run('az', [...args, '--only-show-errors', '-o', 'json']));

function ready(location) {
  if (!/^[a-z0-9]+$/.test(location)) throw new Error('Use an Azure region name such as eastus2.');
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Use Node.js 22 or later: https://nodejs.org');
  if (!cli('azd', ['version']).ok) throw new Error('Install the Azure Developer CLI (azd): https://aka.ms/azd-install');
  if (!cli('az', ['version']).ok) throw new Error('Install the Azure CLI (az): https://aka.ms/installazurecli');
  const signedIn = cli('az', ['account', 'show', '--only-show-errors', '-o', 'json']);
  if (!signedIn.ok) throw new Error('Sign in to Azure first. Run: az login');
  const account = JSON.parse(signedIn.stdout);
  if (account.state !== 'Enabled') throw new Error('The selected subscription is not enabled. Select another one: az account set --subscription <name>');
  const azdSignIn = cli('azd', ['auth', 'login', '--check-status', '--output', 'json']);
  if (!azdSignIn.ok || !/"status":\s*"success"/.test(azdSignIn.stdout)) {
    throw new Error('azd is not signed in. To use your Azure CLI sign-in, run: azd config set auth.useAzCliAuth true');
  }
  console.log('✓ Node.js, Azure CLI and azd are ready.');
  console.log(`✓ Signed in. Subscription: ${account.name}`);
  // Earlier versions cannot create a Foundry project.
  const [major, minor] = az('version')['azure-cli'].split('.').map(Number);
  if (major < 2 || (major === 2 && minor < 80)) throw new Error('Use Azure CLI 2.80 or later. Run: az upgrade');
  const sub = ['--subscription', account.id];
  const permissions = az('rest', '--url', `https://management.azure.com/subscriptions/${account.id}/providers/Microsoft.Authorization/permissions?api-version=2022-04-01`, ...sub);
  const allows = (pattern, action) => {
    const parts = pattern.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return new RegExp(`^${parts.join('.*')}$`, 'i').test(action);
  };
  for (const action of ['microsoft.resources/subscriptions/resourcegroups/write', 'microsoft.authorization/roleassignments/write',
    'microsoft.resources/deployments/write', 'microsoft.cognitiveservices/accounts/write', 'microsoft.web/sites/write']) {
    if (!permissions.value.some(p => p.actions.some(a => allows(a, action)) && !p.notActions.some(a => allows(a, action)))) {
      throw new Error(`Your account cannot do this in the subscription: ${action}. You need the Owner role on a subscription for labs. Without it, use practice mode on the website.`);
    }
  }
  console.log('✓ Your account can create the lab resources and assign roles.');
  const models = az('cognitiveservices', 'model', 'list', '-l', location, ...sub);
  const quotas = az('cognitiveservices', 'usage', 'list', '-l', location, ...sub);
  const available = chatModels.filter(({ name, version, quota }) => {
    const usage = quotas.find(q => q.name.value === quota);
    const match = models.some(({ model }) => model.name === name && model.version === version &&
      model.lifecycleStatus === 'GenerallyAvailable' && String(model.capabilities?.chatCompletion) === 'true' &&
      model.skus?.some(s => s.name === 'GlobalStandard'));
    return match && usage && usage.limit - usage.currentValue >= 10;
  });
  if (!available.length) throw new Error(`${location} has no quota for the models of this lab. Try another region: npm run deploy -- --location swedencentral`);
  console.log(`✓ ${location} has quota for ${available[0].name}.`);
  return account;
}

function lab(name) {
  if (!/^[a-zA-Z0-9-]{1,40}$/.test(name ?? '')) throw new Error('Specify the lab name, for example crystal-foundry-1a2b.');
  return { name, file: join(state, `foundry-${name}.json`), group: `rg-${name}` };
}
function saved({ file }) {
  const record = JSON.parse(readFileSync(file, 'utf8'));
  if (!isGuid(record.subscription) || !isGuid(record.run)) throw new Error('Invalid lab record.');
  return record;
}
const exists = (group, subscription) => az('group', 'exists', '-n', group, '--subscription', subscription);

function init() {
  const { file, group } = lab(get('AZURE_ENV_NAME'));
  const record = { subscription: get('AZURE_SUBSCRIPTION_ID'), run: randomUUID() };
  if (!isGuid(API_CLIENT_ID)) throw new Error('The SmartTodo API client ID is not valid.');
  if (!isGuid(record.subscription)) throw new Error('Select an Azure subscription for this azd environment.');
  if (exists(group, record.subscription) !== false) throw new Error('This group already exists. Select a new, unique environment.');
  const principal = az('ad', 'signed-in-user', 'show', '--query', 'id');
  if (!isGuid(principal) || az('account', 'show', '--query', 'id') !== record.subscription) throw new Error('Match the CLI and azd subscriptions first.');
  mkdirSync(state, { recursive: true });
  writeFileSync(file, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
  azd('set', 'LAB_RUN_ID', record.run);
  azd('set', 'AZURE_PRINCIPAL_ID', principal);
  azd('set', 'SMARTTODO_API_CLIENT_ID', API_CLIENT_ID);
  // If the deployment stops, cleanup can still find the group.
  azd('set', 'AZURE_RESOURCE_GROUP', group);
  console.log(`Prepared ${group} on this computer.`);
}

// Before azd changes or deletes a group, confirm that this run created everything in it.
function confirmOwner({ deleting }) {
  const current = lab(get('AZURE_ENV_NAME'));
  const { name, group } = current;
  const { subscription, run } = saved(current);
  if (subscription !== get('AZURE_SUBSCRIPTION_ID') || run !== get('LAB_RUN_ID')) throw new Error('The environment does not match the original run.');
  if (!deleting && exists(group, subscription) === false) return;
  if (deleting && get('AZURE_RESOURCE_GROUP') !== group) throw new Error('The azd group differs from this run. Do not delete it.');
  const sub = ['--subscription', subscription];
  const groups = az('group', 'list', '--tag', `azd-env-name=${name}`, '--query', '[].name', ...sub);
  if (groups.length !== 1 || groups[0] !== group) throw new Error('The azd environment does not identify exactly one lab group. Stop.');
  const tags = az('group', 'show', '-n', group, '--query', 'tags', ...sub);
  const items = az('resource', 'list', '-g', group, '--query', '[].{id:id,type:type,name:name,tags:tags}', ...sub);
  const owned = tags => tags?.['lab-run'] === run && tags['escape-room'] === 'crystal-forge' && tags['azd-env-name'] === name;
  if (!owned(tags)) throw new Error('Ownership of the group is not confirmed. Stop and inspect it. Do not delete it.');
  const unknown = unownedResources(items, owned, id => az('resource', 'show', '--ids', id, '--query', 'properties.scope', ...sub));
  if (unknown.length) throw new Error(`This run did not tag: ${unknown.map(item => `${item.type} ${item.name}`).join(', ')}. Stop and inspect the group. Do not delete it.`);
  console.log(`${group} · subscription ending ${subscription.slice(-6)} · run tags match.`);
  for (const item of items) console.log(`${item.type}: ${item.name}`);
  console.log('This lab created every resource in this list. No resources were deleted.');
}

// ---------- one command to deploy, open and remove a lab ----------
const update = (current, values) => {
  const record = { ...JSON.parse(readFileSync(current.file, 'utf8')), ...values };
  writeFileSync(current.file, JSON.stringify(record), { mode: 0o600 });
  return record;
};

// The newest lab on this computer that still has its resource group, or a lab that is not deployed yet.
function currentLab() {
  let files = [];
  try { files = readdirSync(state).filter(file => /^foundry-.+\.json$/.test(file)); } catch { /* No lab yet. */ }
  const labs = files.map(file => lab(file.slice(8, -5))).sort((a, b) => statSync(b.file).mtimeMs - statSync(a.file).mtimeMs);
  for (const item of labs) {
    const record = saved(item);
    const present = exists(item.group, record.subscription);
    if (present || !record.deployed) return { ...item, record, present };
  }
}

async function approve(question, command) {
  if (approved) return true;
  if (!process.stdin.isTTY) {
    console.log(`\nNothing changed. After you approve this plan, run: ${command}`);
    return false;
  }
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await input.question(`\n${question} (y/N) `);
  input.close();
  if (/^y(es)?$/i.test(answer.trim())) return true;
  console.log('Nothing changed.');
  return false;
}

// Shows the output of azd while it runs.
function stream(tool, toolArgs) {
  const { status, error } = spawnSync(tool, toolArgs, { cwd: room, stdio: 'inherit' });
  if (error) throw error;
  return status === 0;
}

function openMission(record, group) {
  const link = missionLink({ tenant: record.tenant, subscription: record.subscription, group });
  const [command, options] = { darwin: ['open', []], win32: ['rundll32', ['url.dll,FileProtocolHandler']] }[process.platform] ?? ['xdg-open', []];
  // Remote computers have no browser. The link is always on the screen.
  if (!args.includes('--no-open')) spawn(command, [...options, link], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  console.log(`\nContinue in your browser. If no page opens, use this link:\n${link}\n`);
}

// Sign-in for the last lock needs the SmartTodo API in the learner's directory. It has no secret and gets no access.
const apiInDirectory = () => cli('az', ['ad', 'sp', 'show', '--id', API_CLIENT_ID, '--query', 'id', '-o', 'tsv', '--only-show-errors']).ok;
function addApi() {
  if (cli('az', ['ad', 'sp', 'create', '--id', API_CLIENT_ID, '--only-show-errors', '-o', 'none']).ok) return;
  throw new Error(`Your directory does not let you add the SmartTodo API. Ask an administrator to run: az ad sp create --id ${API_CLIENT_ID}\nNothing was deployed. Without this step, use practice mode on the website.`);
}

async function deploy() {
  const option = name => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
  let current = currentLab();
  if (current?.record.deployed) {
    console.log(`Your lab ${current.group} is already deployed. A new deployment would undo your fixes.\nTo start again, run npm run cleanup first.`);
    return openMission(current.record, current.group);
  }
  console.log('Checking your computer and your subscription…');
  const location = current?.record.location ?? option('--location') ?? REGION;
  const account = ready(location);
  if (current && current.record.subscription !== account.id) throw new Error(`An unfinished lab, ${current.group}, is in another subscription. Select it with: az account set --subscription ${current.record.subscription}`);
  const apiMissing = !apiInDirectory();
  const { name } = current ?? lab(option('--name') ?? `crystal-foundry-${randomBytes(2).toString('hex')}`);
  console.log(`
${current ? 'Continue the deployment of' : 'This deploys'} The Crystal Foundry:
  Subscription    ${account.name}
  Region          ${location}
  Resource group  rg-${name}${current ? '' : ' (new)'}
  Resources       Azure Functions, Storage, Microsoft Foundry, Log Analytics, Application Insights
  Cost            Usually less than $1 if you remove the lab after play. This is an estimate, not a limit.
  Time            About 15 minutes${apiMissing ? `
  Directory       Adds the "Azure Escape Rooms - SmartTodo API" application. It has no secret and no permissions.` : ''}`);
  if (!await approve('Deploy the lab now?', `npm run deploy -- --yes${current ? '' : ` --name ${name}`}${option('--location') ? ` --location ${location}` : ''}`)) return;
  if (apiMissing) addApi();
  if (current) azd('select', name);
  else {
    azd('new', name, '--subscription', account.id, '--location', location);
    init();
    current = lab(name);
  }
  const record = update(current, { location, tenant: account.tenantId, ...(apiMissing && { apiAdded: true }) });
  console.log('\nKeep this window open. While you wait, explore a lesson on the website. The mission page suggests some.\n');
  if (!stream('azd', ['up', '--no-prompt'])) {
    throw new Error('The deployment did not finish. Read the message above, then run npm run deploy again. It continues with the same lab.\nTo remove the lab instead, run npm run cleanup.');
  }
  update(current, { deployed: true });
  console.log(`\n✓ Your lab is ready: ${current.group}`);
  openMission(record, current.group);
}

async function remove() {
  const current = currentLab();
  if (!current) return console.log('This computer has no lab to remove. If you deployed from another computer, run this command there.');
  azd('select', current.name);
  if (current.present) {
    confirmOwner({ deleting: true });
    if (!await approve(`Permanently delete ${current.group} and everything in this list?`, 'npm run cleanup -- --yes')) return;
    console.log('Deleting the lab takes about 10 minutes.');
    if (!stream('azd', ['down', '--force', '--purge', '--no-prompt'])) throw new Error('The cleanup did not finish. Run npm run cleanup again.');
    if (exists(current.group, current.record.subscription) !== false) throw new Error(`${current.group} still exists. Run npm run cleanup again.`);
  }
  if (current.record.apiAdded) {
    const removed = cli('az', ['ad', 'sp', 'delete', '--id', API_CLIENT_ID, '--only-show-errors']).ok;
    console.log(removed ? '✓ Removed the SmartTodo API from your directory.' : 'The SmartTodo API is still in your directory. It has no permissions and no cost.');
  }
  rmSync(join(room, '.azure', current.name), { recursive: true, force: true });
  rmSync(current.file);
  console.log(`✓ ${current.group} is removed. This lab has no more cost.`);
}

function open() {
  const current = currentLab();
  if (!current?.record.deployed) throw new Error('No deployed lab found on this computer. Run npm run deploy first.');
  openMission(current.record, current.group);
}

const modes = {
  deploy, remove, open,
  guard: () => confirmOwner({ deleting: false }),
  inventory: () => confirmOwner({ deleting: true }),
};
try {
  if (!Object.hasOwn(modes, mode)) throw new Error(`Expected one of: ${Object.keys(modes).join(', ')}.`);
  await modes[mode]();
} catch (error) {
  console.error(`\n✗ ${error.code === 'ENOENT' ? 'No local run record. Do not delete an unverified environment.' : error.message}`);
  process.exitCode = 1;
}
