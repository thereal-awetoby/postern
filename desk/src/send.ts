import type { Address, Hex, PublicClient, WalletClient, WriteContractParameters } from 'viem';

/** Sends one transaction at a time and waits for it, so two never take the same number. */
export function sender(client: PublicClient, wallet: WalletClient) {
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = (send: () => Promise<Hex>) => {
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
  const from = { account: wallet.account!, chain: wallet.chain };
  return {
    address: from.account.address,
    write: (request: Omit<WriteContractParameters, 'account' | 'chain'>) => inTurn(() => wallet.writeContract({ ...request, ...from } as WriteContractParameters)),
    pay: (to: Address, value: bigint) => inTurn(() => wallet.sendTransaction({ to, value, ...from })),
    call: (to: Address, data: Hex) => inTurn(() => wallet.sendTransaction({ to, data, ...from })),
  };
}

export type Sender = ReturnType<typeof sender>;
