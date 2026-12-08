import React, { useRef, useState } from 'react';
import { Composer } from '../../components/Composer';
import type { ComposerRef } from '../../components/Composer/types';

const PEOPLE = ['ada', 'alan', 'grace'];

/**
 * A host's own `@name` list, built only on the public Composer API: the caret
 * from `onChange` and the ref, `setSelectionRange` after a pick, a combobox
 * made with `inputAttributes`, and keys taken in the capture phase.
 */
export function ComposerHostMentionHarness(): React.JSX.Element {
  const [value, setValue] = useState('');
  const [cursor, setCursor] = useState(0);
  const [sent, setSent] = useState<string[]>([]);
  const [selection, setSelection] = useState('');
  const composer = useRef<ComposerRef>(null);

  const before = value.slice(0, cursor);
  const match = /(^|\s)@(\w*)$/.exec(before);
  const query = match ? match[2] : null;
  const suggestions = query === null ? [] : PEOPLE.filter((name) => name.startsWith(query));
  const open = suggestions.length > 0;

  const pick = (name: string) => {
    const start = cursor - (query?.length ?? 0);
    const next = `${value.slice(0, start)}${name} ${value.slice(cursor)}`;
    setValue(next);
    setCursor(start + name.length + 1);
    requestAnimationFrame(() => composer.current?.setSelectionRange(start + name.length + 1, start + name.length + 1));
  };

  return (
    <div
      className="dark bg-zinc-950 p-6"
      style={{ width: 600, paddingTop: 200 }}
      onKeyDownCapture={(event) => {
        if (open && event.key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          pick(suggestions[0]);
        }
      }}
    >
      <Composer
        ref={composer}
        core={{
          onSubmit: (message) => setSent((all) => [...all, message]),
          value,
          onChange: (next, at) => {
            setValue(next);
            setCursor(at);
          },
          placeholder: 'Ask',
          inputAttributes: {
            id: 'host-input',
            'aria-label': 'Message the host',
            role: 'combobox',
            'aria-expanded': String(open),
          },
        }}
      />
      {open && (
        <ul data-testid="mentions">
          {suggestions.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      )}
      <output data-testid="sent">{JSON.stringify(sent)}</output>
      <output data-testid="cursor">{cursor}</output>
      <output data-testid="selection">{selection}</output>
      <button
        data-testid="read-selection"
        onClick={() => setSelection(`${composer.current?.selectionStart}-${composer.current?.selectionEnd}`)}
      >
        Read
      </button>
      <button data-testid="select-2-4" onClick={() => composer.current?.setSelectionRange(2, 4)}>
        Select
      </button>
    </div>
  );
}
