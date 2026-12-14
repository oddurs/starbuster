"use client";

import {
  forwardRef,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { ChevronDown, Search, X } from "lucide-react";

export type InputSize = "sm" | "md";

const CONTROL_BASE = [
  "w-full rounded-[var(--radius-md)] border bg-[var(--bg-canvas)] text-[var(--ink-primary)]",
  "placeholder:text-[var(--ink-muted)] transition-colors",
  "disabled:cursor-not-allowed disabled:bg-[var(--bg-subtle)] disabled:text-[var(--ink-muted)]",
].join(" ");

const CONTROL_BORDER_DEFAULT =
  "border-[var(--border-default)] hover:border-[var(--border-strong)] focus-visible:border-[var(--accent)]";
const CONTROL_BORDER_INVALID =
  "border-[var(--tone-fail-ink)] hover:border-[var(--tone-fail-ink)] focus-visible:border-[var(--tone-fail-ink)]";

const INPUT_SIZE_CLASSES: Record<InputSize, string> = {
  sm: "h-8 px-2.5 text-xs",
  md: "h-9 px-3 text-sm",
};

const SELECT_SIZE_CLASSES: Record<InputSize, string> = {
  sm: "h-8 pl-2.5 pr-8 text-xs",
  md: "h-9 pl-3 pr-9 text-sm",
};

const SEARCH_SIZE_CLASSES: Record<InputSize, string> = {
  sm: "h-8 pl-8 pr-8 text-xs",
  md: "h-9 pl-9 pr-9 text-sm",
};

function FieldWrapper({
  id,
  label,
  hint,
  error,
  className,
  children,
}: {
  id: string;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  if (!label && !hint && !error) {
    if (className) {
      return <div className={className}>{children}</div>;
    }
    return <>{children}</>;
  }
  return (
    <div className={["space-y-1.5", className].filter(Boolean).join(" ")}>
      {label ? (
        <label
          htmlFor={id}
          className="block text-xs font-medium text-[var(--ink-primary)]"
        >
          {label}
        </label>
      ) : null}
      {children}
      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="text-xs leading-5 text-[var(--tone-fail-ink)]"
        >
          {error}
        </p>
      ) : hint ? (
        <p
          id={`${id}-hint`}
          className="text-xs leading-5 text-[var(--ink-muted)]"
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface InputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  size?: InputSize;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  invalid?: boolean;
  code?: boolean;
  wrapperClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    id,
    size = "md",
    label,
    hint,
    error,
    invalid = false,
    code = false,
    className = "",
    wrapperClassName = "",
    "aria-describedby": ariaDescribedBy,
    ...rest
  },
  ref
) {
  const autoId = useId();
  const controlId = id ?? autoId;
  const isInvalid = invalid || Boolean(error);
  const describedBy = [
    ariaDescribedBy,
    error ? `${controlId}-error` : hint ? `${controlId}-hint` : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <FieldWrapper
      id={controlId}
      label={label}
      hint={hint}
      error={error}
      className={wrapperClassName}
    >
      <input
        ref={ref}
        id={controlId}
        aria-invalid={isInvalid || undefined}
        aria-describedby={describedBy || undefined}
        className={[
          CONTROL_BASE,
          isInvalid ? CONTROL_BORDER_INVALID : CONTROL_BORDER_DEFAULT,
          INPUT_SIZE_CLASSES[size],
          code ? "font-code" : "tnum",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        {...rest}
      />
    </FieldWrapper>
  );
});

export interface SearchInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "type"> {
  size?: InputSize;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  shortcutHint?: string;
  clearLabel?: string;
  onValueChange?: (value: string) => void;
  onClear?: () => void;
  wrapperClassName?: string;
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  function SearchInput(
    {
      id,
      size = "md",
      label,
      hint,
      error,
      shortcutHint,
      clearLabel = "Clear search",
      value,
      defaultValue,
      onChange,
      onValueChange,
      onClear,
      className = "",
      wrapperClassName = "",
      disabled,
      "aria-describedby": ariaDescribedBy,
      ...rest
    },
    ref
  ) {
    const autoId = useId();
    const controlId = id ?? autoId;
    const innerRef = useRef<HTMLInputElement | null>(null);
    const isControlled = value !== undefined;
    const [uncontrolledValue, setUncontrolledValue] = useState<string>(
      typeof defaultValue === "string"
        ? defaultValue
        : defaultValue !== undefined
          ? String(defaultValue)
          : ""
    );

    const currentValue = isControlled ? String(value ?? "") : uncontrolledValue;
    const hasValue = currentValue.length > 0;
    const isInvalid = Boolean(error);
    const describedBy = [
      ariaDescribedBy,
      error ? `${controlId}-error` : hint ? `${controlId}-hint` : undefined,
    ]
      .filter(Boolean)
      .join(" ");

    const assignRef = (node: HTMLInputElement | null) => {
      innerRef.current = node;
      if (typeof ref === "function") {
        ref(node);
      } else if (ref) {
        ref.current = node;
      }
    };

    const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
      const next = event.target.value;
      if (!isControlled) {
        setUncontrolledValue(next);
      }
      onChange?.(event);
      onValueChange?.(next);
    };

    const handleClear = () => {
      if (!isControlled) {
        setUncontrolledValue("");
      }
      onValueChange?.("");
      onClear?.();
      innerRef.current?.focus();
    };

    return (
      <FieldWrapper
        id={controlId}
        label={label}
        hint={hint}
        error={error}
        className={wrapperClassName}
      >
        <div className="relative flex items-center">
          <Search
            strokeWidth={1.75}
            aria-hidden="true"
            className={[
              "pointer-events-none absolute text-[var(--ink-muted)]",
              size === "sm" ? "left-2.5 h-3.5 w-3.5" : "left-3 h-4 w-4",
            ].join(" ")}
          />
          <input
            ref={assignRef}
            id={controlId}
            type="search"
            value={currentValue}
            disabled={disabled}
            onChange={handleChange}
            aria-invalid={isInvalid || undefined}
            aria-describedby={describedBy || undefined}
            className={[
              CONTROL_BASE,
              isInvalid ? CONTROL_BORDER_INVALID : CONTROL_BORDER_DEFAULT,
              SEARCH_SIZE_CLASSES[size],
              shortcutHint && !hasValue ? "pr-14" : "",
              "tnum [&::-webkit-search-cancel-button]:appearance-none",
              className,
            ]
              .filter(Boolean)
              .join(" ")}
            {...rest}
          />
          {hasValue && !disabled ? (
            <button
              type="button"
              onClick={handleClear}
              aria-label={clearLabel}
              className={[
                "absolute right-1.5 inline-flex cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]",
                size === "sm" ? "h-5 w-5" : "h-6 w-6",
              ].join(" ")}
            >
              <X
                strokeWidth={1.75}
                aria-hidden="true"
                className="h-3.5 w-3.5"
              />
            </button>
          ) : shortcutHint ? (
            <kbd
              aria-hidden="true"
              className="pointer-events-none absolute right-2 inline-flex items-center rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--ink-muted)] tnum"
            >
              {shortcutHint}
            </kbd>
          ) : null}
        </div>
      </FieldWrapper>
    );
  }
);

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  size?: InputSize;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  invalid?: boolean;
  options?: readonly SelectOption[];
  wrapperClassName?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  function Select(
    {
      id,
      size = "md",
      label,
      hint,
      error,
      invalid = false,
      options,
      children,
      className = "",
      wrapperClassName = "",
      disabled,
      "aria-describedby": ariaDescribedBy,
      ...rest
    },
    ref
  ) {
    const autoId = useId();
    const controlId = id ?? autoId;
    const isInvalid = invalid || Boolean(error);
    const describedBy = [
      ariaDescribedBy,
      error ? `${controlId}-error` : hint ? `${controlId}-hint` : undefined,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <FieldWrapper
        id={controlId}
        label={label}
        hint={hint}
        error={error}
        className={wrapperClassName}
      >
        <div className="relative flex items-center">
          <select
            ref={ref}
            id={controlId}
            disabled={disabled}
            aria-invalid={isInvalid || undefined}
            aria-describedby={describedBy || undefined}
            className={[
              CONTROL_BASE,
              "cursor-pointer appearance-none tnum",
              isInvalid ? CONTROL_BORDER_INVALID : CONTROL_BORDER_DEFAULT,
              SELECT_SIZE_CLASSES[size],
              className,
            ]
              .filter(Boolean)
              .join(" ")}
            {...rest}
          >
            {options
              ? options.map((opt) => (
                  <option
                    key={opt.value}
                    value={opt.value}
                    disabled={opt.disabled}
                  >
                    {opt.label}
                  </option>
                ))
              : children}
          </select>
          <ChevronDown
            strokeWidth={1.75}
            aria-hidden="true"
            className={[
              "pointer-events-none absolute text-[var(--ink-muted)]",
              size === "sm" ? "right-2 h-3.5 w-3.5" : "right-2.5 h-4 w-4",
            ].join(" ")}
          />
        </div>
      </FieldWrapper>
    );
  }
);
