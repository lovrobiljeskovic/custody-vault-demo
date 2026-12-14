"use client";

import { QueryClient } from "@tanstack/react-query";
import { createConfig as createZamaConfig } from "@zama-fhe/react-sdk/wagmi";
import { indexedDBStorage } from "@zama-fhe/sdk";
import { sepolia as zamaSepolia } from "@zama-fhe/sdk/chains";
import { web } from "@zama-fhe/sdk/web";
import { createConfig, createStorage, fallback, http } from "wagmi";
import { sepolia } from "wagmi/chains";
import { injected } from "wagmi/connectors/injected";
import { runStore } from "@/stores/run-store";

const rpcs = ["https://ethereum-sepolia-rpc.publicnode.com", process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL]
  .filter((url): url is string => Boolean(url))
  .map((url) => http(url));

// Module-level on purpose: recreating a config on re-render would reset the SDK and the wallet session.
export const wagmiConfig = createConfig({
  chains: [sepolia],
  transports: { [sepolia.id]: fallback(rpcs) },
  connectors: [injected()],
  storage: createStorage({ storage: typeof window === "undefined" ? undefined : window.localStorage }),
  // The page is rendered disconnected on the server; restoring the session after mount avoids a hydration mismatch.
  ssr: true,
});

export const zamaConfig = createZamaConfig({
  wagmiConfig,
  chains: [zamaSepolia],
  relayers: { [zamaSepolia.id]: web() },
  storage: indexedDBStorage,
  permitStorage: indexedDBStorage,
  // Every SDK event goes into the recording, decrypted values included: the replay has no wallet to decrypt with.
  onEvent: (event) => runStore.add(`sdk:${event.type}`, { ...event }),
});

export const queryClient = new QueryClient();
