# Confidential yield for custody clients

- **Hosted app (demo mode, no wallet needed):** TODO: link added when the app is hosted
- **Video walkthrough:** TODO: link added when the video is recorded

A custodian's client portal for Zama confidential vaults on Sepolia, plus a step-by-step replay of one real deposit and one real withdrawal. For every step the replay answers three questions: who sent the transaction, who was granted access to the encrypted value and by what, and who can decrypt it.

## The partner: a custodian

The partner is a custodian (a kind of partner, not a real company). Its users are institutional clients with idle stablecoins in custody. A client instructs an allocation to a yield vault or a withdrawal, the custody account signs it, and the client can give its auditor read access.

A public yield vault would publish each client's allocation. Through a confidential vault, the chain shows who took part and each batch's total, and not how much each client put in.

### What was adapted for them, and why

| Adaptation | Why a custodian needs it |
|---|---|
| **Wording.** Actions are "Allocate to vault" and "Request withdrawal"; statuses are "Queued", "Settling", "Delivered". | Clients give instructions and wait for settlement. Batches, handles and keepers are the mechanism, so they stay in the walkthrough. |
| **Auditor read access.** The custody account delegates decryption of its share balance and batch positions to an auditor's address (three transactions, one per contract). The auditor signs its own permit, sends no transaction and needs no ETH. A wallet without the delegation is shown being refused. | A custodian has to prove holdings to auditors and clients without handing over any power to move funds. |
| **Permit scope shown before signing.** The portal says what the signature allows (decrypt this account's values on four contracts for 30 days, no funds moved) before the wallet opens. Decryption only happens after an explicit click. | A custodian's signing policy needs to know what each signature authorises. |
| **Fallback buttons.** If the keeper has not dispatched, finalized or paid out a batch, the portal offers those actions itself, and "Take it back" for a cancelled batch. | A custodian will not accept depending on a third party's bot to get client funds back. Anyone may send these transactions. |
| **Not built: production signing.** The demo signs with a browser wallet. | A custodian signs through a policy engine or HSM. The SDK's `prepareDeposit`, `prepareRedeem`, `prepareClaim`, `prepareDispatch`, `prepareFinalize` and `prepareQuit` return raw calls for that. The HSM must also sign EIP-712 typed data, for permits. |

### Product and walkthrough

Two parts of the app are the product, as the custodian would present it to clients:

- **Client portal**: holdings, instructions (allocate, withdraw, unshield), instructions in progress, auditor access.
- **Auditor view**: the auditor's wallet reads what was delegated to it.

The rest is the walkthrough for the partner session, and would not ship to clients:

- **Demo: recorded run**: the replay of our Sepolia run. This is the demo mode. It is the default tab and needs no wallet. It shows the whole run (30 steps) or only the deposit (14 steps), which is the walk the video takes.
- **View as** switch: redraws every amount as the public, the custody account, the auditor or another depositor sees it on-chain.
- **This session's run**: the same timeline, built live from what the connected wallet does.

"Testnet funding" (mint mock USDC and shield it) is neither: it stands in for stablecoins that are already in custody.

## Run it

Needs Node 22 (20.12 or later should work) and pnpm.

```sh
pnpm install
cp .env.example .env    # optional for the app, required for the script
pnpm dev                # http://localhost:3000
```

With no wallet connected the app opens on the recorded run. Nothing else is needed to step through it.

To do a real run, use a browser wallet (injected, for example MetaMask) on Sepolia with some Sepolia ETH:

1. Connect, and pick what the wallet acts as in the header (Custody, Auditor or Other depositor).
2. Client portal, "Testnet funding": mint and shield mock USDC. Shield more than you will deposit, and well before: the shield amount is public.
3. "Sign the permit", then "Allocate to vault". The shares arrive when the batch settles, about hourly.
4. "Grant read access" to a second address, switch to that wallet, set it to Auditor, and use "Auditor view".
5. "Request withdrawal", wait for the redeem batch, then "Unshield".
6. "Export run.json" saves the recording. Replacing `recording/run.json` with it changes what the demo mode replays.

A second depositor can join the same batch from the command line, so that the public total is not one account's deposit:

```sh
pnpm script check                                                    # read-only: addresses, balances, the open batch
ROLE=depositor2 AMOUNT=15 RUN_FILE=depositor2.json pnpm script deposit
ROLE=depositor2 RUN_FILE=depositor2.json pnpm script watch           # follows the batch until the shares are paid
```

Merge its file into the app's run with "Import a recording".

Checks:

```sh
pnpm typecheck
pnpm test
pnpm build
```

### Environment variables

`.env.example` lists every variable the code reads. None holds a real key.

| Variable | Read by | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SEPOLIA_RPC_URL` | app and script | Sepolia RPC endpoint. The app works without it, through a public node. It ships to the browser, so use a free-tier key only. |
| `CUSTODY_PRIVATE_KEY` | script | Testnet account the script acts with when `ROLE=custody`. |
| `DEPOSITOR2_PRIVATE_KEY` | script | Testnet account for `ROLE=depositor2`. |
| `ROLE`, `AMOUNT`, `RUN_FILE` | script, optional | Which key, how much USDC, and which file under `recording/` to append to. |

## Code layout

`src` follows [bulletproof-react](https://github.com/alan2207/bulletproof-react): shared code at the top, one folder per feature, and the page composes the features. Features do not import each other.

```
src/
  app/          page, layout, provider (wagmi, React Query, Zama)
  features/
    run/        the timeline: recording entries to steps, batch diagram
    desk/       client portal: hooks/ (actions), api/ (chain and SDK reads), components/
    audit/      auditor view: delegated decryption
  components/   shared: ui/ (shadcn), value, action-form
  config/       contract addresses and the vault definition
  stores/       the browser's run store (localStorage)
  utils/        recording entries, who-can-read rule, formatting
  lib/          configured libraries: Zama SDK and wagmi config, cn
scripts/run.ts  the same flow from Node, used to make the recording
```

## Versions and addresses

- **SDK:** `@zama-fhe/sdk` and `@zama-fhe/react-sdk` **3.9.2**, which is npm `latest` (checked 2026-12-13; the beta and alpha channels are not used).
- **Network:** Sepolia, chain id 11155111. Relayer: the SDK's `sepolia` preset, unchanged, no API key.
- **Vault:** `gauntlet-usdc-frontier-v2`

| Contract | Address |
|---|---|
| Mock USDC (public `mint`) | [`0x9b5Cd13b8eFbB58Dc25A05CF411D8056058aDFfF`](https://sepolia.etherscan.io/address/0x9b5Cd13b8eFbB58Dc25A05CF411D8056058aDFfF) |
| cUSDC (confidential token) | [`0x7c5BF43B851c1dff1a4feE8dB225b87f2C223639`](https://sepolia.etherscan.io/address/0x7c5BF43B851c1dff1a4feE8dB225b87f2C223639) |
| cShare (confidential vault shares) | [`0x16F928eb87505eDD08554aa8B28c30f46F7B0c66`](https://sepolia.etherscan.io/address/0x16F928eb87505eDD08554aa8B28c30f46F7B0c66) |
| Deposit batcher | [`0x3bF788Df17883354e36ce484666AEDF480eC830E`](https://sepolia.etherscan.io/address/0x3bF788Df17883354e36ce484666AEDF480eC830E) |
| Redeem batcher | [`0x348c6057d679C5F6Fab034d38872E40394B06849`](https://sepolia.etherscan.io/address/0x348c6057d679C5F6Fab034d38872E40394B06849) |
| ACL (delegations are sent here) | [`0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D`](https://sepolia.etherscan.io/address/0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D) |

| Account in the run | Address |
|---|---|
| Custody | [`0x552833e25d461C7acbA395f3f091d6081E929700`](https://sepolia.etherscan.io/address/0x552833e25d461C7acbA395f3f091d6081E929700) |
| Other depositor | [`0x8F8f35247122c088A3f32c2698C773BEf47478A9`](https://sepolia.etherscan.io/address/0x8F8f35247122c088A3f32c2698C773BEf47478A9) |
| Auditor (sent no transaction) | [`0x268d3A816acD200E624bBe617F0d60B80eEb95bd`](https://sepolia.etherscan.io/address/0x268d3A816acD200E624bBe617F0d60B80eEb95bd) |
| Keepers (not ours) | [`0xA90b53dD02b09eb978764AC136A6C59326BF78B7`](https://sepolia.etherscan.io/address/0xA90b53dD02b09eb978764AC136A6C59326BF78B7), [`0x974b27af6914F9A5976c777d840ff5F406F3f828`](https://sepolia.etherscan.io/address/0x974b27af6914F9A5976c777d840ff5F406F3f828) |

## The recorded run: transactions

The run is in `recording/run.json`, recorded on 2026-12-13 between 13:44 and 15:29 UTC. It holds 20 transactions. Each was checked on Sepolia: mined, successful, and sent by the account named here. "Step" is the row in the app's recorded run, in its whole-run view.

Custody shielded 50 USDC and joined deposit batch #689 with 40 cUSDC. The other depositor joined with 15, so the public total was 55. Custody then redeemed 20 cShare through redeem batch #694 and unshielded 10 cUSDC.

| Step | What | Sent by | Transaction |
|---|---|---|---|
| 3 | Mint test USDC | Custody account | [`0x30001e7107fdae731719eaf9165f12535e8e4e8cfc475fb6d1d5d826e1bb3a1b`](https://sepolia.etherscan.io/tx/0x30001e7107fdae731719eaf9165f12535e8e4e8cfc475fb6d1d5d826e1bb3a1b) |
| 4 | Shield USDC into cUSDC: approve | Custody account | [`0xe2cdc2332ec101bd3cb6ef50ea9d88abe78c856a278104466e7ecef11db867da`](https://sepolia.etherscan.io/tx/0xe2cdc2332ec101bd3cb6ef50ea9d88abe78c856a278104466e7ecef11db867da) |
| 4 | Shield USDC into cUSDC: wrap | Custody account | [`0xa233a2c5aef86c66c00ff54b6e3ce77e1f54429aaff614e8bb73d1f708047978`](https://sepolia.etherscan.io/tx/0xa233a2c5aef86c66c00ff54b6e3ce77e1f54429aaff614e8bb73d1f708047978) |
| 6 | Join deposit batch #689 | Custody account | [`0x5a93dfa57050c381a482b74ab43588bc3f5da4328af259128ce14570e5f85584`](https://sepolia.etherscan.io/tx/0x5a93dfa57050c381a482b74ab43588bc3f5da4328af259128ce14570e5f85584) |
| 8 | Mint test USDC | Other depositor | [`0x75570cd46232167335f61c7685e2bf4927413f2522d1b60b8c73475efb77b231`](https://sepolia.etherscan.io/tx/0x75570cd46232167335f61c7685e2bf4927413f2522d1b60b8c73475efb77b231) |
| 9 | Shield USDC into cUSDC: approve | Other depositor | [`0x3c1d03628dc14542eb23811c5dfe7b3c2e1fb692e2edfc3f3984ee88d2799f71`](https://sepolia.etherscan.io/tx/0x3c1d03628dc14542eb23811c5dfe7b3c2e1fb692e2edfc3f3984ee88d2799f71) |
| 9 | Shield USDC into cUSDC: wrap | Other depositor | [`0xb65a26bd2d59cda17dd986802505e3ff110a2b2d49debdac64071ba94d6f80b2`](https://sepolia.etherscan.io/tx/0xb65a26bd2d59cda17dd986802505e3ff110a2b2d49debdac64071ba94d6f80b2) |
| 11 | Join deposit batch #689 | Other depositor | [`0x9a86fdd37a31734749d51d89f9f019ff78abe5e88c0c6c0a3076b95155dab2fc`](https://sepolia.etherscan.io/tx/0x9a86fdd37a31734749d51d89f9f019ff78abe5e88c0c6c0a3076b95155dab2fc) |
| 12 | Batch #689 dispatched | Keeper | [`0xc10a75759325ad109ee9bf6d2bfb54b794ed65385179d7cd69d61907a54952da`](https://sepolia.etherscan.io/tx/0xc10a75759325ad109ee9bf6d2bfb54b794ed65385179d7cd69d61907a54952da) |
| 13 | Batch #689 finalized | Keeper | [`0x722eb51ab1b2b4d848162859e9894f7418f6ffe8f4db14e7adaf3107a0d47875`](https://sepolia.etherscan.io/tx/0x722eb51ab1b2b4d848162859e9894f7418f6ffe8f4db14e7adaf3107a0d47875) |
| 14 | cShare paid to both depositors (one transaction, steps 14 and 15) | Keeper | [`0xc5049133d4ba5ba1e5f7ed4a73f7f7e351b2983a42afd631b5572a3dc6ef7c55`](https://sepolia.etherscan.io/tx/0xc5049133d4ba5ba1e5f7ed4a73f7f7e351b2983a42afd631b5572a3dc6ef7c55) |
| 18 | Delegate read access to the auditor: cShare token | Custody account | [`0x9402457e1f9b881d288cff7b4944e07f84b5190738e947307b2a5393b4bfdb69`](https://sepolia.etherscan.io/tx/0x9402457e1f9b881d288cff7b4944e07f84b5190738e947307b2a5393b4bfdb69) |
| 18 | Delegate read access to the auditor: deposit batcher | Custody account | [`0x03c56f408036239d9d0cf557025ee5828fa6ebe2c4e8e91a6ea33258fd8e6b36`](https://sepolia.etherscan.io/tx/0x03c56f408036239d9d0cf557025ee5828fa6ebe2c4e8e91a6ea33258fd8e6b36) |
| 18 | Delegate read access to the auditor: redeem batcher | Custody account | [`0xbbbfbd76a9275b02869a96f1bff541fac425dee8f34ab0fad8d5cc210f137c3d`](https://sepolia.etherscan.io/tx/0xbbbfbd76a9275b02869a96f1bff541fac425dee8f34ab0fad8d5cc210f137c3d) |
| 22 | Join redeem batch #694 | Custody account | [`0x5beaa8484f22ab37aa49bc8becda967cfcdd2ea5852d3e1f1f59b3ff19cd2a16`](https://sepolia.etherscan.io/tx/0x5beaa8484f22ab37aa49bc8becda967cfcdd2ea5852d3e1f1f59b3ff19cd2a16) |
| 26 | Batch #694 dispatched | Keeper | [`0x71cfd167089532f850bad253c716d7f4a2a56c490e2f33a8a7da0468a6fecb9c`](https://sepolia.etherscan.io/tx/0x71cfd167089532f850bad253c716d7f4a2a56c490e2f33a8a7da0468a6fecb9c) |
| 27 | Batch #694 finalized | Keeper | [`0x71eb0b082dfa4074476925e3220b0f02306a7041f67e02a2f2133d261b82970f`](https://sepolia.etherscan.io/tx/0x71eb0b082dfa4074476925e3220b0f02306a7041f67e02a2f2133d261b82970f) |
| 28 | cUSDC paid to custody account | Keeper | [`0xb6783497818cc9cf382e1c43a3efc8b455d7211216d28b58fa4756653edf6922`](https://sepolia.etherscan.io/tx/0xb6783497818cc9cf382e1c43a3efc8b455d7211216d28b58fa4756653edf6922) |
| 30 | Unshield cUSDC back to USDC: unwrap request | Custody account | [`0x64918d31b326ab38bf80389a9016ee2f8597d96e0597179a857a55b014e0327f`](https://sepolia.etherscan.io/tx/0x64918d31b326ab38bf80389a9016ee2f8597d96e0597179a857a55b014e0327f) |
| 30 | Unshield cUSDC back to USDC: finalize | Custody account | [`0x6256d97ee468bedae1c0f019e99162206fd3ee2dd17e888c8c1d0f1249d2ca80`](https://sepolia.etherscan.io/tx/0x6256d97ee468bedae1c0f019e99162206fd3ee2dd17e888c8c1d0f1249d2ca80) |

Steps without a transaction (encrypting an amount, decrypting a balance, the auditor's reads, the refused read) are signatures or off-chain work, and are in the replay with no link.

## What stays public

Said in the video, because a partner's engineers will ask:

- Who joined a batch, and when. Addresses are never hidden.
- Every shield and unshield amount.
- Each batch's total and exchange rate, once it settles.
- In this run: the other depositor shielded exactly 15 USDC right before joining, so its deposit can be guessed, and custody's 40 then follows from the total of 55. Redeem batch #694 had custody alone, so its public total of 20 is the redemption. Batching hides an amount only among several depositors whose shielding does not give them away.
