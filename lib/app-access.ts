import { headers } from "next/headers";
import {
  fromEnv,
  Unavailable,
  type AppUser,
  type AppAccessClient,
} from "@appthrust/app-access";

// Only local configuration errors should render the connection setup page.
export class PlatformConfigurationError extends Unavailable {}

let client: AppAccessClient | PlatformConfigurationError | undefined;

function appAccess(): AppAccessClient {
  if (!client) {
    try {
      client = fromEnv("PLATFORM");
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      // Cache configuration failure too; changing connection env requires a restart.
      client = new PlatformConfigurationError();
    }
  }
  if (client instanceof PlatformConfigurationError) throw client;
  return client;
}

/** Require app:use plus any additional permission, before every protected read/write. */
export async function requireUser(permission = "app:use"): Promise<AppUser> {
  const user = await appAccess().requireUser(await headers());
  if (permission !== "app:use") user.require(permission);
  return user;
}
