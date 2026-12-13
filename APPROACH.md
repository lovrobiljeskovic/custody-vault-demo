# Approach

## Product feedback: a read made right after a receipt can hit a node that is one block behind, and the SDK reports it as a terminal error

### What happened

Both cases came from the same cause: a load-balanced public RPC endpoint (the `sepolia` preset's default, publicnode) answered a read from a node that had not yet seen the block my transaction was mined in.

1. **Shield, right after a mint.** I waited for the mint's receipt and called `shield`. The SDK's own pre-check read the ERC-20 balance, got the old value, and threw `InsufficientERC20BalanceError`. The wallet did hold the tokens.
2. **Decrypt, right after a join.** I joined a batch, waited for the receipt, read my position handle and decrypted it. The access-list check ran against a lagging node and refused: the app got `NotEntitledError` for a value the account was granted one block earlier. It is in my recording: at 14:35:38 UTC on 2026-12-13 a decrypt of the redeem position failed after 103 ms (`AclUserDecryptionError` in the SDK's event), and the identical call succeeded 40 seconds later.

The second one cost the most time. "Not entitled" is the exact error a real access-control bug would produce, so I went looking for a missing grant in the batcher before I suspected the node. Reading right after a join also sometimes returned no position handle at all.

I worked around both in the app: poll the balance after the mint before shielding, and retry the position read and its decrypt a few times (`readPosition` in `src/lib/vault.ts`).

### What I would change

The SDK already knows about this on one path. In `packages/sdk/src/errors/decrypt.ts`, a denied *delegated* decrypt becomes a retryable `DelegationNotPropagatedError`, and the comment names "the consumer's RPC serves a lagging block" as a cause. The direct path, with the same cause, stays a terminal `NotEntitledError`.

- **Give the direct path the same treatment**, at least when the value is fresh. A retryable error that says "the node may be behind the block that granted this" would have saved the detour. Failing that, say it in the `NotEntitledError` message.
- **Pin follow-up reads to the receipt's block.** `deposit` and `shield` already wait for a receipt, so the SDK knows the block number. Its own pre-checks and the reads that follow (balance before shield, position after join) could wait until the node has reached that block.
- **Say it in the docs**, in "Building a UI": after any write, a read from a load-balanced endpoint can be one block stale, and what the two symptoms look like.

I have not tested these changes; they are what I would propose.

### Smaller things I noticed

- The docs samples override `relayerUrl` with a proxy path that a reader does not have. On Sepolia the preset works unchanged, with no key.
- `exchangeRateDecimals` is documented as 9. On Sepolia it is 12 on `gauntlet-usdc-frontier-v2` and 6 on the Quickstart vault. The SDK reads it on-chain, so only hand-written maths breaks.
- After a claim, the batcher holds a non-zero handle (an encrypted zero), so `readBatch` still lists `claim` among the actions. I detect delivery from the `Claimed` event instead.
- One unshield failed between its two transactions with `DecryptionFailedError: Public decryption failed`. `resumeUnshield` finished it. I do not know the cause.

## AI assistance

### How I used it

I used Claude Code throughout, in three ways.

- **To learn before building.** I had not used the SDK or heard of confidential vaults. I had it teach me the model in six lessons from the docs and the SDK source, then quiz me. I scored 5 out of 15 on the recall round, which told me which parts I could not yet explain to a partner, and I kept a glossary of what I got wrong.
- **To check facts against source instead of docs.** For example, that `FHE.allow` reverts unless the caller already has access, what `FHE.fromExternal` grants, and the exact EIP-712 permit fields. These came from the verified contracts on Sourcify and from the SDK repository.
- **To write most of the code.** I made the decisions (a custodian, the full round trip, the auditor, what to hide in the timeline), ran every wallet step myself, and checked each recorded transaction on Sepolia.

### One thing it got wrong

It recorded a signature I declined in my wallet as an access-control refusal.

The auditor view records each read as either decrypted or refused, and the refused read is one of the points of the demo: a wallet with no delegation cannot read the custody account's balance. The first version treated any failure on that path as a refusal. When I declined the permit signature in the wallet, the timeline gained a step saying the access list had refused the read. That was false, and it was false about exactly the thing the session is meant to explain.

I caught it clicking through the app. The fix was to treat `SigningRejectedError` as what it is, and to drop any such entries already stored (`src/components/Auditor.tsx`, `src/lib/recorder.ts`). The refusal in the final recording is a real one: `DelegationNotFoundError`, raised by the SDK's check of the on-chain delegation.

Two more of the same kind, both wrong statements in the walkthrough and not crashes: the batch diagram said the batch had a single depositor while the public total next to it showed two; and a test had the previous recording's total written into it, so it would have passed against stale data.

What I took from it: the code it writes is usually fine, and the claims the app makes about access control are where I had to check every line myself.

## Time

TODO: fill in the real figure. This took well over the 5 focused hours suggested, not counting batch waits. Where the time went:

- **Learning first.** The lessons, the quiz and the glossary came before any code. That was a choice: the deliverable is an explanation, and I could not have given it otherwise.
- **Batch waits and reruns.** Two round trips in all (deposit batches #683 and #689, redeem batches #688 and #694), each with two waits of up to an hour. The last one is the recording.
- **A UI rework.** After the first manual run I moved the components to a shared component library and made every multi-transaction action show its steps, because a failed second transaction was otherwise invisible.
