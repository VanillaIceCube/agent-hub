"use strict";

function reviewBotLogin(appSlug) {
  if (typeof appSlug !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(appSlug)) throw new Error("App identity unavailable");
  return appSlug + "[bot]";
}

async function identity(github, appSlug) {
  const login = reviewBotLogin(appSlug);
  const { data } = await github.rest.users.getByUsername({ username: login });
  if (data.type !== "Bot" || data.login !== login || !Number.isSafeInteger(data.id)) throw new Error("App bot identity invalid");
  return { login, id: data.id };
}

module.exports = { identity, reviewBotLogin };
