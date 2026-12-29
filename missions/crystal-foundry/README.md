# The Crystal Foundry

SmartTodo is a small web app. Its API must turn a todo, such as "Plan the team offsite", into 3 to 5 action steps
with an AI model in Microsoft Foundry. It does not work. Find out why, and fix it. Each fix opens one of five locks.

- **Time:** 3 to 15 minutes to deploy, then 20 to 40 minutes to play
- **Cost:** usually less than $1 if you remove the lab after play. This is an estimate, not a limit. Azure prices change by region.
- **Play here:** [techexpeditions.dev](https://techexpeditions.dev/missions/crystal-foundry/)

## What you need

- An Azure subscription in which you have the **Owner** role. The lab creates resources and assigns roles. Use your own subscription, not a shared or production one.
- [Git](https://git-scm.com) and [Node.js 22 or later](https://nodejs.org)
- [Azure CLI](https://aka.ms/installazurecli) (`az`) 2.80 or later
- [Azure Developer CLI](https://aka.ms/azd-install) (`azd`)
- Optional: GitHub Copilot, in the [GitHub Copilot app](https://github.com/features/ai/github-app), VS Code or [Copilot CLI](https://docs.github.com/copilot/how-tos/copilot-cli/cli-getting-started)

Do you use a work account? Your organization can require an administrator to approve the website. If approval is a problem, use a personal subscription or practice mode.

## Sign in

Run these commands one time. The second command lets `azd` use your Azure CLI sign-in.

```text
az login
azd config set auth.useAzCliAuth true
```

If you have more than one subscription, select the one for the lab:

```text
az account set --subscription <name-or-id>
```

## Deploy the lab

```text
git clone https://github.com/DanWahlin/tech-expeditions-basecamp.git
cd tech-expeditions-basecamp
npm run deploy
```

The command first checks your tools, your access and the model quota. Then it shows the subscription, the resources and the cost. Nothing is deployed until you type `y`.

The deployment usually takes 3 to 15 minutes. Keep the terminal open. While you wait, explore a lesson on the website. When the lab is ready, your browser opens the mission with your lab already selected. Sign in and start at lock 1.

If no page opens, use the link in the terminal, or run `npm run open`.

At the start, all five locks are closed. This is correct: the lab is broken on purpose.

## Fix the locks

The website shows the clues, the hints and the result of each check. You make the fixes in your own subscription.

- **Use any tool.** The mission checks the result, not the tool. You can use Bicep with `azd`, the Azure CLI, the [Azure portal](https://portal.azure.com/) or the [Microsoft Foundry portal](https://ai.azure.com/).
- **Use managed identity.** Do not add API keys.
- **Take care with `azd up`.** It applies the Bicep files again, so it can undo fixes that you made with other tools. For a code change, use `azd deploy api`.
- **Run `azd` in the mission folder:** `missions/crystal-foundry`.

| # | Lock | Opens when |
|---|------|------------|
| 1 | Foundry project | The project that the API calls exists in the Foundry resource of the lab |
| 2 | API configuration | The API's settings name that project and the agreed model deployment |
| 3 | API identity access | The API's managed identity has a role that can use the project |
| 4 | Model deployment | A chat model deployment named `smarttodo-steps` exists |
| 5 | AI steps work | The API returns 3 to 5 steps for a real request |

**Two parts of Azure need time.** A new Foundry project can need 20 minutes or more before an app can use it, and a new role can need 5 to 20 minutes. This is normal. The mission tells you when Azure is ready.

## Clean up

When you finish, remove the lab so that it does not cost more:

```text
npm run cleanup
```

The command lists every resource in your lab and waits for your approval. It deletes only the resource group that this lab created. It takes about 10 minutes.

## Troubleshooting

| Problem | What to do |
|---------|-----|
| `npm run deploy` says that your account cannot do something | You need the **Owner** role on the subscription. Select another subscription with `az account set --subscription <name-or-id>`, or use practice mode. |
| The region has no quota for the models | Try another region: `npm run deploy -- --location swedencentral` |
| The deployment stops before it is ready | Read the last message, then run `npm run deploy` again. It continues with the same lab. |
| `unable to find a resource tagged with 'azd-service-name: api'` | Azure does not list the new Function App yet. Wait one minute, then run `npm run deploy` again. |
| The website does not show your lab | Make sure that you signed in to the correct directory. Run `npm run open` to open the mission with the correct directory and lab. |
| Microsoft shows "Need admin approval" | Your organization controls which apps can use Azure. Ask an administrator, or use a personal subscription or practice mode. |
| SmartTodo says that Azure is still preparing the project | Wait. Do not create the project again. The website checks each minute and tells you when it is ready. |
| SmartTodo returns HTTP 500 with a Foundry error | Read the code in the message. `ResourceNotFound` or `NotFound` is about the project. `DeploymentNotFound` is about the model deployment. Status 401 or 403 is about access. |
| Foundry returns 401 or 403 after you added a role | Check the identity, the role and the scope. If they are correct, wait. A new role can need 20 minutes. |
| SmartTodo shows the same error after `azd deploy api` | Azure can run the earlier code for a minute. Wait, then test again. |
| SmartTodo returns 429 | Wait ten seconds between requests. The lab permits 12 requests. After that, continue in practice mode. |
| `npm run cleanup` finds a resource that the lab did not create | Nothing was deleted. Look at the resource in the Azure portal. If you added it, delete it there, then run the command again. |
