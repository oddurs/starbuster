import type {
  ReactNode,
  TableHTMLAttributes,
  TdHTMLAttributes,
  ThHTMLAttributes,
  HTMLAttributes,
} from "react";

export type CellAlign = "left" | "right" | "center";
export type DataTableDensity = "default" | "compact";

const ALIGN_CLASSES: Record<CellAlign, string> = {
  left: "text-left",
  right: "text-right",
  center: "text-center",
};

export interface DataTableProps extends TableHTMLAttributes<HTMLTableElement> {
  framed?: boolean;
  density?: DataTableDensity;
  caption?: ReactNode;
  srOnlyCaption?: boolean;
  minWidthClassName?: string;
  containerClassName?: string;
  children: ReactNode;
}

export function DataTable({
  framed = true,
  density = "default",
  caption,
  srOnlyCaption = true,
  minWidthClassName = "",
  containerClassName = "",
  className = "",
  children,
  ...rest
}: DataTableProps) {
  return (
    <div
      className={[
        "w-full overflow-x-auto bg-[var(--bg-canvas)]",
        framed
          ? "rounded-[var(--radius-md)] border border-[var(--border-default)]"
          : "border-y border-[var(--border-default)]",
        containerClassName,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <table
        data-density={density}
        className={[
          "w-full border-collapse text-left text-sm text-[var(--ink-primary)]",
          density === "compact"
            ? "[&_th]:py-2 [&_td]:py-1.5 [&_td]:text-xs"
            : "",
          minWidthClassName,
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        {...rest}
      >
        {caption ? (
          <caption
            className={
              srOnlyCaption
                ? "sr-only"
                : "border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-left text-xs text-[var(--ink-secondary)]"
            }
          >
            {caption}
          </caption>
        ) : null}
        {children}
      </table>
    </div>
  );
}

export interface DataTableHeadProps
  extends HTMLAttributes<HTMLTableSectionElement> {
  sticky?: boolean;
  children: ReactNode;
}

export function DataTableHead({
  sticky = false,
  className = "",
  children,
  ...rest
}: DataTableHeadProps) {
  return (
    <thead
      className={[
        "border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)]",
        sticky ? "sticky top-0 z-10" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {children}
    </thead>
  );
}

export interface DataTableBodyProps
  extends HTMLAttributes<HTMLTableSectionElement> {
  children: ReactNode;
}

export function DataTableBody({
  className = "",
  children,
  ...rest
}: DataTableBodyProps) {
  return (
    <tbody
      className={[
        "divide-y divide-[var(--border-default)] bg-[var(--bg-canvas)]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {children}
    </tbody>
  );
}

export interface DataTableRowProps extends HTMLAttributes<HTMLTableRowElement> {
  interactive?: boolean;
  highlighted?: boolean;
  children: ReactNode;
}

export function DataTableRow({
  interactive = false,
  highlighted = false,
  className = "",
  children,
  ...rest
}: DataTableRowProps) {
  return (
    <tr
      className={[
        highlighted ? "bg-[var(--accent-subtle)]" : "",
        interactive ? "transition-colors hover:bg-[var(--bg-subtle)]" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {children}
    </tr>
  );
}

export interface DataTableHeaderCellProps
  extends ThHTMLAttributes<HTMLTableCellElement> {
  align?: CellAlign;
  numeric?: boolean;
  nowrap?: boolean;
  children?: ReactNode;
}

export function DataTableHeaderCell({
  align,
  numeric = false,
  nowrap = true,
  scope = "col",
  className = "",
  children,
  ...rest
}: DataTableHeaderCellProps) {
  const resolvedAlign: CellAlign = align ?? (numeric ? "right" : "left");
  return (
    <th
      scope={scope}
      className={[
        "px-3 py-2.5 font-medium text-[var(--ink-secondary)]",
        ALIGN_CLASSES[resolvedAlign],
        nowrap ? "whitespace-nowrap" : "",
        numeric ? "tnum" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {children}
    </th>
  );
}

export interface DataTableCellProps
  extends TdHTMLAttributes<HTMLTableCellElement> {
  align?: CellAlign;
  numeric?: boolean;
  code?: boolean;
  muted?: boolean;
  nowrap?: boolean;
  children?: ReactNode;
}

export function DataTableCell({
  align,
  numeric = false,
  code = false,
  muted = false,
  nowrap = false,
  className = "",
  children,
  ...rest
}: DataTableCellProps) {
  const resolvedAlign: CellAlign = align ?? (numeric ? "right" : "left");
  return (
    <td
      className={[
        "px-3 py-2.5 align-top",
        ALIGN_CLASSES[resolvedAlign],
        numeric ? "tnum whitespace-nowrap" : "",
        code ? "font-code text-xs" : "",
        muted
          ? "text-[var(--ink-secondary)]"
          : code
            ? "text-[var(--ink-secondary)]"
            : "text-[var(--ink-primary)]",
        nowrap ? "whitespace-nowrap" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {children}
    </td>
  );
}

export interface DataTableNumericCellProps
  extends Omit<DataTableCellProps, "numeric" | "align"> {
  align?: CellAlign;
}

export function DataTableNumericCell({
  align = "right",
  className = "",
  children,
  ...rest
}: DataTableNumericCellProps) {
  return (
    <DataTableCell
      align={align}
      numeric
      className={className}
      {...rest}
    >
      {children}
    </DataTableCell>
  );
}

export interface DataTableCodeCellProps
  extends Omit<DataTableCellProps, "code"> {
  nowrap?: boolean;
}

export function DataTableCodeCell({
  nowrap = true,
  className = "",
  children,
  ...rest
}: DataTableCodeCellProps) {
  return (
    <DataTableCell
      code
      nowrap={nowrap}
      className={className}
      {...rest}
    >
      {children}
    </DataTableCell>
  );
}

export interface DataTableEmptyRowProps {
  colSpan: number;
  message: ReactNode;
}

export function DataTableEmptyRow({
  colSpan,
  message,
}: DataTableEmptyRowProps) {
  return (
    <tr>
      <td
        colSpan={colSpan}
        className="px-4 py-8 text-center text-sm text-[var(--ink-secondary)]"
      >
        {message}
      </td>
    </tr>
  );
}
