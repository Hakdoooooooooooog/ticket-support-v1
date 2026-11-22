"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface FilterSelectOption {
  value: string;
  label: string;
}

export interface FilterSelectProps {
  value: string;
  options: ReadonlyArray<FilterSelectOption>;
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
}

export function FilterSelect({
  value,
  options,
  onChange,
  ariaLabel,
  className = "",
}: FilterSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const activeOption =
    options.find((opt) => opt.value === value) ?? options[0];

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        onClick={() => setIsOpen((prev) => !prev)}
        className={`ts-select h-8 text-xs py-0 px-2.5 inline-flex items-center justify-between gap-2 min-w-[140px] cursor-pointer ${
          value !== "ALL"
            ? "border-spruce-500/60 dark:border-spruce-400/50 text-spruce-900 dark:text-white font-semibold"
            : ""
        }`}
      >
        <span className="truncate">{activeOption?.label ?? ""}</span>
        <ChevronDown
          className={`size-3.5 text-spruce-400 shrink-0 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className="ts-dropdown-menu absolute left-0 top-full mt-1 min-w-full w-48 z-50 py-1 shadow-lg"
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <li
                key={opt.value}
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(opt.value);
                  setIsOpen(false);
                }}
                className={`px-2.5 py-1.5 text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  selected
                    ? "bg-spruce-100/90 dark:bg-spruce-800/80 text-spruce-950 dark:text-white font-semibold"
                    : "text-spruce-700 dark:text-spruce-200 hover:bg-spruce-50 dark:hover:bg-spruce-800/50"
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {selected && (
                  <Check className="size-3.5 text-spruce-600 dark:text-spruce-300 shrink-0" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
