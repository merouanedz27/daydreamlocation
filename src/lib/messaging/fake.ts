import type { MessageChannel } from "./types";

/** Développement et tests : accepte tout, n'envoie RIEN. */
export const fakeChannel: MessageChannel = {
  async send() {
    return { kind: "accepted" };
  },
};
