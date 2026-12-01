"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiChevronDown } from "react-icons/fi";
import "./custom-dropdown.css";

export type CustomDropdownOption = { value: string; label: string; disabled?: boolean };

export function CustomDropdown({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = "Select an option",
  disabled = false,
  className = "",
}: {
  value: string;
  options: CustomDropdownOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const listId = useId();
  const labelId = useId();
  const selected = options.find(option => option.value === value);

  const positionMenu = () => {
    const box = root.current?.getBoundingClientRect();
    if (box) setMenuPosition({ top: box.bottom + 6, left: box.left, width: box.width });
  };

  const toggle = () => {
    if (open) { setOpen(false); return; }
    positionMenu();
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", positionMenu);
    window.addEventListener("scroll", positionMenu, true);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", positionMenu);
      window.removeEventListener("scroll", positionMenu, true);
    };
  }, [open]);

  const dropdownMenu = open && menuPosition && <div className="custom-dropdown-menu" id={listId} role="listbox" aria-labelledby={labelId} ref={menu} style={{ top: menuPosition.top, left: menuPosition.left, width: menuPosition.width }}>
    {options.map(option => <button
      type="button"
      role="option"
      aria-selected={option.value === value}
      disabled={option.disabled}
      className={option.value === value ? "selected" : ""}
      key={option.value}
      onClick={() => { onChange(option.value); setOpen(false); }}
    >{option.label}</button>)}
  </div>;

  return <div className={`custom-dropdown ${open ? "is-open" : ""} ${className}`} ref={root}>
    <span className="custom-dropdown-sr-label" id={labelId}>{ariaLabel}</span>
    <button
      type="button"
      className="custom-dropdown-trigger"
      aria-labelledby={labelId}
      aria-haspopup="listbox"
      aria-controls={listId}
      aria-expanded={open}
      disabled={disabled}
      onClick={toggle}
      onKeyDown={event => { if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); if (!open) toggle(); } }}
    >
      <span>{selected?.label || placeholder}</span><FiChevronDown />
    </button>
    {dropdownMenu && createPortal(dropdownMenu, document.body)}
  </div>;
}
