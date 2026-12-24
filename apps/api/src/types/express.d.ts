import type { AuthedUser } from "../middleware/require-auth.js";
import type { MemberRole } from "@wine-stewart/shared";

declare global {
  namespace Express {
    interface Request {
      user?: AuthedUser;
      membership?: { inventoryId: string; role: MemberRole };
      /** Set by requireApiToken: the single cellar an external token can reach. */
      apiInventory?: { id: string; name: string; ownerId: string };
    }
  }
}

export {};
