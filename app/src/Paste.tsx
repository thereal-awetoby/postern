import { useState } from 'react';

interface Props {
  label: string;
  hint: string;
  fault: (text: string) => string | null;
  whole: (text: string) => boolean;
  onDone: (text: string) => void;
}

/** A line to paste an address on. It is taken as soon as it is complete and nothing is wrong with it. */
export function Paste({ label, hint, fault, whole, onDone }: Props) {
  const [text, setText] = useState('');
  const wrong = text ? fault(text) : null;
  return (
    <label className="paste">
      <span className="sr">{label}</span>
      <input
        value={text}
        placeholder={hint}
        autoFocus
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        aria-invalid={!!wrong}
        onChange={(e) => {
          const next = e.target.value.trim();
          setText(next);
          if (whole(next) && !fault(next)) onDone(next);
        }}
      />
      {wrong && <span className="fault">{wrong}</span>}
    </label>
  );
}
