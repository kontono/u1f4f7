import { useMutation } from "@tanstack/react-query";
import { type FormEvent, type KeyboardEvent, useState } from "react";

interface Props {
  value: string;
  /** What is being edited, for screen readers: "Collection name". */
  label: string;
  maxLength: number;
  /** Shown in italics when there is no text. Without it, text is required. */
  emptyText?: string;
  /** Allows line breaks, with Shift+Enter. */
  multiline?: boolean;
  onSave(value: string): Promise<unknown>;
}

/** Text that becomes a field when clicked. Enter saves and Escape cancels. */
export function EditableText({
  value,
  label,
  maxLength,
  emptyText,
  multiline = false,
  onSave,
}: Props) {
  const [draft, setDraft] = useState<string>();
  const [returnFocus, setReturnFocus] = useState(false);
  const save = useMutation({ mutationFn: onSave });

  function close(focusText: boolean) {
    setReturnFocus(focusText);
    setDraft(undefined);
    save.reset();
  }

  if (draft === undefined || save.isPending) {
    // Shows the new text while it is being saved.
    const text = draft === undefined ? value : draft.trim();
    return (
      <button
        type="button"
        className="editable"
        // Keeps keyboard users where they were after they finish editing.
        autoFocus={returnFocus}
        disabled={save.isPending}
        title={`Edit ${label.toLowerCase()}`}
        onClick={() => setDraft(value)}
      >
        {text || <em>{emptyText}</em>}
      </button>
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const next = draft!.trim();
    if (next === value) return close(true);
    setReturnFocus(true);
    save.mutate(next, { onSuccess: () => setDraft(undefined) });
  }

  function handleKey(event: KeyboardEvent<HTMLElement>) {
    // Enter can also confirm a word while typing Japanese or Chinese.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") close(true);
    if (event.key === "Enter" && multiline && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.closest("form")?.requestSubmit();
    }
  }

  const field = {
    "aria-label": label,
    autoFocus: true,
    maxLength,
    value: draft,
    onKeyDown: handleKey,
  };
  return (
    <form
      className="editing"
      onSubmit={submit}
      onBlur={(event) => {
        // Clicking away closes the field, unless that would lose a change.
        const left = !event.currentTarget.contains(event.relatedTarget);
        if (left && draft === value) close(false);
      }}
    >
      {multiline ? (
        <textarea
          {...field}
          rows={2}
          onChange={(event) => setDraft(event.target.value)}
        />
      ) : (
        <input
          {...field}
          required={emptyText === undefined}
          // Spaces alone don't count as a name.
          pattern={emptyText === undefined ? ".*\\S.*" : undefined}
          onChange={(event) => setDraft(event.target.value)}
        />
      )}
      <button type="submit" aria-label="Apply" title="Apply">
        ✓
      </button>
      {save.error && <p role="alert">{save.error.message}</p>}
    </form>
  );
}
