import { useId } from "react";

interface Props {
  title: string;
  /** Shown when the "i" is hovered, focused, or tapped. */
  info: string;
}

/** A field's heading, with an "i" that explains what the field is for. */
export function FieldHeading({ title, info }: Props) {
  const id = useId();
  return (
    <div className="heading">
      <strong>{title}</strong>
      <button
        type="button"
        className="info"
        aria-label={`About ${title.toLowerCase()}`}
        aria-describedby={id}
        // Safari doesn't focus a button when it is clicked or tapped.
        onClick={(event) => event.currentTarget.focus()}
        onKeyDown={(event) => {
          if (event.key === "Escape") event.currentTarget.blur();
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 11v6M12 7v.01" />
        </svg>
      </button>
      <span role="tooltip" id={id}>
        {info}
      </span>
    </div>
  );
}
