import type { PublicClient, WalletClient, WriteContractParameters } from 'viem';

/** Sends one transaction at a time and waits for it, so two never take the same number. */
export function sender(client: PublicClient, wallet: WalletClient) {
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = (send: () => Promise<`0x${string}`>) => {
    const turn = async () => {
      const hash = await send();
      const { status } = await client.waitForTransactionReceipt({ hash });
      if (status !== 'success') throw new Error(`${hash} was reverted`);
      return hash;
    };
    const mine = last.then(turn, turn);
    last = mine;
    return mine;
  };
  const account = wallet.account!;
  return {
    address: account.address,
    write: (request: Omit<WriteContractParameters, 'account' | 'chain'>) => inTurn(() => wallet.writeContract({ ...request, account, chain: wallet.chain } as WriteContractParameters)),
    pay: (to: `0x${string}`, value: bigint) => inTurn(() => wallet.sendTransaction({ to, value, account, chain: wallet.chain })),
  };
}

export type Sender = ReturnType<typeof sender>;
