import bnb from './tokens/bnb.svg';
import usdc from './tokens/usdc.svg';
import usdt from './tokens/usdt.svg';
import zec from './tokens/zec.svg';
import { Icon, type IconName } from './Icon';

const logos = { BNB: bnb, USDC: usdc, USDT: usdt, ZEC: zec };
export type Symbol = keyof typeof logos;

/** A token's logo, with a small mark for its chain or for what happened to it. */
export const Token = ({ name, logo = logos[name!], mark }: { name?: Symbol; logo?: string; mark?: 'BNB' | IconName }) => (
  <span className="token">
    <img src={logo} alt="" />
    {mark === 'BNB' ? (
      <img className="mark" src={bnb} alt="" />
    ) : (
      mark && (
        <i className="mark">
          <Icon name={mark} />
        </i>
      )
    )}
  </span>
);
