"use strict";

async function reviewBotLogin(github, appSlug) {
  if (!appSlug) appSlug = (await github.rest.apps.getAuthenticated()).data?.slug;
  return appSlug ? `${appSlug}[bot]` : "";
}

async function identity(github, appSlug) {
  const login = await reviewBotLogin(github, appSlug);
  if (!/^[a-z0-9][a-z0-9-]*\[bot\]$/.test(login)) throw new Error("App identity unavailable");
  const { data } = await github.rest.users.getByUsername({ username: login });
  if (data.type !== "Bot" || data.login !== login || !Number.isSafeInteger(data.id)) throw new Error("App bot identity invalid");
  return { login, id: data.id };
}

module.exports = { identity, reviewBotLogin };
