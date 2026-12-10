/** Starts the registry server. */

import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig(process.env);
const app = await createApp(config);
app.server.listen(config.port, config.host, () => {
  console.log(`MAP registry on ${config.baseUrl.origin} (${app.registry.listings.length} resources)`);
  if (!config.submissions) console.log("Resources are published through GitHub. Set MAP_SUBMISSIONS=1 to accept submissions in this server.");
  if (config.previewVotes) console.log("Votes are kept on this computer only, because GitHub sign-in is not set up.");
  else if (config.signing === undefined) console.log("No signing key is set, so resources can be published but not verified.");
  for (const problem of app.registry.problems) console.error(`Damaged release ignored: ${problem}`);
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void app.close().then(() => process.exit(0)));
