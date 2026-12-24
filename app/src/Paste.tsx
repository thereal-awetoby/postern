import { useRef, useState } from 'react';
import { Icon } from './Icon';

interface Props {
  label: string;
  hint: string;
  fault: (text: string) => string | null;
  whole: (text: string) => boolean;
  onDone: (text: string) => void;
}

/** A field for an address. It is taken as soon as it is complete and nothing is wrong with it. */
export function Paste({ label, hint, fault, whole, onDone }: Props) {
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const wrong = text ? fault(text) : null;

  const take = (value: string) => {
    const next = value.trim();
    setText(next);
    if (whole(next) && !fault(next)) onDone(next);
  };

  return (
    <div className="paste">
      <div className="field" data-wrong={!!wrong || undefined}>
        <input
          ref={field}
          aria-label={label}
          aria-invalid={!!wrong}
          value={text}
          placeholder={hint}
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(e) => take(e.target.value)}
        />
        {text ? (
          <button
            type="button"
            className="wipe"
            aria-label="Clear"
            onClick={() => {
              setText('');
              field.current?.focus();
            }}
          >
            <Icon name="close" />
          </button>
        ) : (
          <button
            type="button"
            className="small-button"
            onClick={() => {
              // Browsers may refuse to read the clipboard. Then the field is ready for a paste by hand.
              field.current?.focus();
              navigator.clipboard?.readText?.().then(take, () => {});
            }}
          >
            Paste
          </button>
        )}
      </div>
      {wrong && (
        <p className="fault" role="alert">
          {wrong}
        </p>
      )}
    </div>
  );
}
