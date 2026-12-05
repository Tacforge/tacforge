"use client";
import { useId } from "react";
import { OPENS_AT_LAUNCH } from "@/lib/preview";

/**
 * Preview mode's action button: visible, focusable (so keyboard users reach the explanation), but disabled
 * (aria-disabled) and inert. Its tooltip, "Opens at launch", shows on hover and on focus and is its accessible
 * description.
 */
export function SoonButton({ label, secondary = false, block = false }: { label: string; secondary?: boolean; block?: boolean }) {
  const id = useId();
  return (
    <span className={`soon${block ? " block" : ""}`}>
      <button type="button" className={`btn${secondary ? " secondary" : ""}${block ? " block" : ""}`} aria-disabled="true" aria-describedby={id} onClick={(e) => e.preventDefault()}>
        {label}
      </button>
      <span role="tooltip" id={id} className="soon-tip xsmall">{OPENS_AT_LAUNCH}</span>
    </span>
  );
}
