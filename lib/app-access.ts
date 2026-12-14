import { headers } from "next/headers";
import {
  fromEnv,
  Unavailable,
  type AppUser,
  type AppAccessClient,
} from "@appthrust/app-access";

let client: AppAccessClient | Unavailable | undefined;

function appAccess(): AppAccessClient {
  if (!client) {
    try {
      client = fromEnv("PLATFORM");
    } catch {
      // Cache configuration failure too; changing connection env requires a restart.
      client = new Unavailable();
    }
  }
  if (client instanceof Unavailable) throw client;
  return client;
}

/** Require app:use plus any additional permission, before every protected read/write. */
export async function requireUser(permission = "app:use"): Promise<AppUser> {
  const user = await appAccess().requireUser(await headers());
  if (permission !== "app:use") user.require(permission);
  return user;
}
