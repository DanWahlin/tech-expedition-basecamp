import { app } from '@azure/functions';
import { FoundryError, probe, respond, settings } from '../foundry.js';
import { allowedCaller, reserveAttempt } from '../allowance.js';
import { readSteps } from '../reply.js';

// A small, fixed set of todos keeps the room about Foundry, not about data.
const TODOS = new Map([
  ['42', 'Plan the team offsite'],
  ['7', 'Move the blog to Azure Static Web Apps'],
  ['13', 'Prepare a talk about agentic coding'],
]);

const json = (status, body) => ({ status, jsonBody: body });

app.http('health', {
  methods: ['GET'],
  route: 'health',
  authLevel: 'anonymous',
  handler: async () => {
    return json(200, { status: 'ok', ...settings() });
  },
});

// The website calls this each minute while Azure prepares a new project or role. It does not use the model.
app.http('foundry', {
  methods: ['GET'],
  route: 'foundry',
  authLevel: 'anonymous',
  handler: async (request, context) => {
    if (!allowedCaller(request.headers)) return json(403, { error: 'Sign in with the assigned lab account.', requestId: context.invocationId });
    try {
      return json(200, await probe());
    } catch (error) {
      context.error('Foundry check failed', context.invocationId, error.name, error.code);
      return json(502, { error: 'The Foundry check did not complete.', requestId: context.invocationId });
    }
  },
});

app.http('steps', {
  methods: ['POST'],
  route: 'todos/{id}/steps',
  authLevel: 'anonymous',
  handler: async (request, context) => {
    if (!allowedCaller(request.headers)) return json(403, { error: 'Sign in with the assigned lab account.', requestId: context.invocationId });
    const title = TODOS.get(request.params.id);
    if (!title) return json(404, { error: 'Unknown task.', requestId: context.invocationId });

    let content;
    try {
      const reason = await reserveAttempt();
      if (reason) return json(429, { error: reason, requestId: context.invocationId });
      content = await respond([
        { role: 'system', content: 'You break a todo into 3 to 5 concrete action steps. Use 6 words or fewer for each step.' },
        { role: 'user', content: title },
      ]);
    } catch (error) {
      const foundry = error instanceof FoundryError;
      context.error('Checklist failed', context.invocationId, error.name, error.code);
      return json(foundry ? 500 : 502, {
        error: foundry ? `Foundry: ${error.status} ${error.code}` : 'The checklist service is unavailable.',
        foundryStatus: foundry ? error.status : null,
        foundryCode: foundry ? error.code : null,
        requestId: context.invocationId,
      });
    }

    const { steps, error } = readSteps(content);
    // The learner's own lab returns the reply, so the learner can compare it with the code.
    if (error) return json(502, { error, reply: content.slice(0, 2000), requestId: context.invocationId });
    return json(200, { id: request.params.id, title, steps });
  },
});
