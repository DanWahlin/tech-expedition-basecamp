// Opens the mission with the lab already selected. The IDs identify the lab, but they give no access to it.
// The part after # stays in the browser and does not go to the website's server.
const site = process.env.TECH_EXPEDITION_URL || 'https://techexpeditions.dev';

export const missionLink = ({ tenant, subscription, group }) =>
  `${site.replace(/\/$/, '')}/missions/crystal-foundry/#/ready/${tenant}/${subscription}/${group}`;
