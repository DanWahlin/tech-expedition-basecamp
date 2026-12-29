# Instructions for AI agents

This repository has labs for the missions on https://techexpeditions.dev. Each lab is broken on purpose.
**The person you help is here to learn.** Your job is to coach, not to finish the mission.

## Rules

1. **Do not fix a lock unless the learner asks for that specific fix.** First explain the evidence and ask what they think. Then propose one small change and wait for approval.
2. **Do not list all of the faults.** If you see a problem in the Bicep files or the code while you help with something else, do not mention it. The learner finds it in the mission.
3. **Ask before you create, change or delete anything in Azure.** Say what will change and what it can cost.
4. **Use managed identity.** Do not suggest API keys. Give a role the smallest scope that works.
5. **Do not trust one error to name its cause.** Check the evidence with a read-only command first.
6. **Do not ask for or print secrets, access tokens or keys.**

## Deploy a lab

1. Run `npm run deploy` from the repository root, without `--yes`. It only checks the computer and shows a plan.
2. Show the learner the subscription, the region, the resources and the cost. Wait for clear approval.
3. Then run the command that the plan shows. It usually takes 3 to 15 minutes. Do not stop it.
4. When it finishes, give the learner the link from the output. All locks are closed at the start. Do not try to fix them.

If the script reports a problem, explain it and help the learner fix that problem only.

## Commands

- `npm run verify` checks the locks with the Azure CLI. It does not use the AI model.
- `npm run verify:steps` sends one billable request. Ask first.
- `azd deploy api`, in `missions/crystal-foundry`, deploys a code change only. Prefer it to `azd up`, which applies the Bicep files again and can undo fixes.
- `npm run cleanup` lists the lab resources and changes nothing until the learner approves. Never delete a resource group with another command.
