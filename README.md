# Tech Expeditions Basecamp

Every expedition starts at base camp. This repository has the code for the hands-on missions on
[techexpeditions.dev](https://techexpeditions.dev).

In a mission, you deploy a small app to your own Azure subscription. The app is broken on purpose.
You find the cause, fix it with GitHub Copilot or your own tools, and see the result in a 3D world on the website.

![The Crystal Foundry: a workshop, a crystal and a gate on three floating islands](images/crystal-foundry.jpg)

**No Azure subscription?** You do not need this repository. Select **Enter practice room** on the website.
Practice mode has the same mission with simulated resources.

## Missions

| Mission | What you learn | Time | Azure cost |
|---|---|---|---|
| [The Crystal Foundry](missions/crystal-foundry/README.md) | Connect an app to an AI model in Microsoft Foundry with managed identity | 3 to 15 min to deploy, 20 to 40 min to play | Usually less than $1 |

## Quick start

You need [Git](https://git-scm.com), [Node.js 22 or later](https://nodejs.org), the
[Azure CLI](https://aka.ms/installazurecli) and the [Azure Developer CLI (azd)](https://aka.ms/azd-install).
You also need an Azure subscription in which you have the **Owner** role.

**1. Sign in to Azure.**

```text
az login
azd config set auth.useAzCliAuth true
```

**2. Get the code and deploy the mission.**

```text
git clone https://github.com/DanWahlin/tech-expeditions-basecamp.git
cd tech-expeditions-basecamp
npm run deploy
```

The command checks your computer and your subscription. Then it shows what it will create and what it costs.
Nothing is deployed until you approve.

**3. Play.** When the lab is ready, your browser opens the mission. Sign in and start at lock 1.

**4. Clean up.** When you finish, remove everything that the mission created:

```text
npm run cleanup
```

## Commands

Run these commands from this folder.

| Command | What it does |
|---|---|
| `npm run deploy` | Shows the plan, waits for your approval, then deploys the lab. If a deployment stops, run it again to continue. |
| `npm run open` | Opens the mission for your lab in the browser |
| `npm run verify` | Checks the five locks in the terminal. It does not use the AI model. |
| `npm run verify:steps` | Runs the last test in the terminal. It sends one request to your AI model. |
| `npm run cleanup` | Lists the resources of your lab, waits for your approval, then deletes them |

## Use GitHub Copilot

Open this folder in the GitHub Copilot app, VS Code or Copilot CLI. [AGENTS.md](AGENTS.md) tells Copilot how to
help you without giving away the answers. You can ask, for example:

> Help me deploy The Crystal Foundry. Show me the plan and the cost, and wait for my approval.

## Get help

Read [Troubleshooting](missions/crystal-foundry/README.md#troubleshooting) first. If that does not help,
[open an issue](https://github.com/DanWahlin/tech-expeditions-basecamp/issues). Do not put subscription IDs, email
addresses or tokens in an issue.

## License

[MIT](LICENSE)
