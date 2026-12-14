# Approach

## Product feedback: right after a join, the holder's decrypt fails with "no permission" when the true answer is "not yet"

### What happened

I joined a batch, waited for the receipt, read my position handle and decrypted it. The SDK's ACL check (`persistAllowed`, read in the client) refused: the app got `NotEntitledError` for a value the account already had permission on.

The join was mined in block 12329650 at 14:35:36 UTC on 2026-12-13, and `persistAllowed` is true for my account from that block on. The decrypt failed two seconds later, at 14:35:38, after 103 ms (`AclUserDecryptionError` in the SDK's event, in my recording). The identical call succeeded 40 seconds later.

I guess the decrypt took me the most time because I first thought there's something wrong with a grant.

### Why I think the node was behind

I did not log which block the node answered from, so this is my explanation and not a measurement. But I saw the same thing in a second place, and there the old state is visible in the error itself.

Right after a mint, I waited for the receipt and called `shield`. The SDK's pre-check read the ERC-20 balance and threw `InsufficientERC20BalanceError: requested 50000000, available 6300000`. 6.3 USDC was the balance before the mint. On-chain the wallet held 50 from the mint's block (12329420) onwards. So the read was answered from a state before my transaction.

I worked around both by polling the balance after the mint before shielding, and by retrying the position read and its decrypt a few times (`readPosition` in `src/features/desk/api/read-vault.ts`).

### What I would change

When a delegate (my auditor) decrypts and the ACL check says no, the SDK retries for a few seconds. If that fails, it returns `DelegationNotPropagatedError`, which means "try again shortly". The comment in the code (`packages/sdk/src/errors/decrypt.ts`) even names the cause: "the consumer's RPC serves a lagging block".

When the holder decrypts their own value, it is the same check and it can fail for the same reason. But there the SDK returns `NotEntitledError` straight away, which means "you have no permission, do not retry".

So I would change two things:

1. **Treat the holder's decrypt like the delegate's.** When the ACL check says no, retry for a few seconds before giving up. If it still says no, the error message should say that the node may be behind.
2. **Say it in the docs**, in "Building a UI": a read made right after a write can return the state from before the write.

A possible extra: `deposit` waits for the receipt, so the SDK knows which block the join is in.

## AI assistance

### How I used it

I used Claude Code throughout, in three ways.

- **To learn before building.** I had not used the SDK, did come across ZAMA a couple of times on Twitter so I had an inkling of what awaits me. I had it teach me the model in six lessons from the docs and the SDK source.
- **To check facts against source instead of docs.** For example, that `FHE.allow` reverts unless the caller already has access, what `FHE.fromExternal` grants, and the exact EIP-712 permit fields. These came from the verified contracts on Sourcify and from the SDK repository.
- **To write most of the code.**

### One thing it got wrong

It recorded a signature I declined in my wallet as an access-control refusal.

The demo shows that a wallet without a delegation cannot read the custody account's balance. The first version counted every failed read as that kind of refusal. So when I declined the permit signature in my wallet, the timeline said the ACL had refused the read. That was false: nothing was refused, I had just clicked rejecte in my wallet.

I caught it clicking through the app. The fix was to treat `SigningRejectedError` as what it is, and to drop any such entries already stored (`src/features/audit/components/auditor.tsx`, `src/stores/run-store.ts`). The refusal in the final recording is a real one: `DelegationNotFoundError`, raised by the SDK's check of the on-chain delegation.

Also, the batch diagram said the batch had a single depositor while the public total next to it showed two.

It also told me that I have to remember my batch reference (the batcher and the batch id), and that without it I could never find my batch again. Obviously, the join transaction emits a `Joined(batchId, account, amount)` event, so the batch id can always be looked up from the transaction.

## Time

To be honest, I didnt count the time per se, I think I spent a couple of more hours than intended on the whole thing trying to make a good sense of the ZAMA protocol in general, still trying my best :).
