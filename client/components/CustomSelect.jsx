import { useEffect, useId, useRef, useState } from 'react';

export function CustomSelect({ id, labelId, value, options, onChange }) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const listRef = useRef(null);
  const listboxId = useId();
  const selectedIndex = Math.max(0, options.findIndex((opt) => opt.value === value));
  const selectedOption = options[selectedIndex] ?? options[0];

  useEffect(() => {
    if (!open) return undefined;
    setActiveIndex(selectedIndex);
    const onPointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, selectedIndex]);

  useEffect(() => {
    if (open) listRef.current?.focus();
  }, [open]);

  const selectAt = (index) => {
    const chosen = options[index];
    if (!chosen) return;
    onChange(chosen.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onTriggerKeyDown = (event) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      setOpen(true);
    }
  };

  const onListKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % options.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + options.length) % options.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(options.length - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectAt(activeIndex);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  return <div className="custom-select" ref={rootRef}>
    <button ref={triggerRef} id={id} type="button" className="custom-select-trigger"
      aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listboxId : undefined}
      aria-labelledby={`${labelId} ${id}`} onClick={() => setOpen((current) => !current)}
      onKeyDown={onTriggerKeyDown}>
      <span className="custom-select-value">{selectedOption?.label ?? ''}</span>
      <svg className="custom-select-chevron" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M4 6l4 4 4-4" />
      </svg>
    </button>
    {open && <ul ref={listRef} id={listboxId} className="custom-select-menu" role="listbox"
      aria-labelledby={labelId} aria-activedescendant={`${listboxId}-opt-${activeIndex}`}
      tabIndex={-1} onKeyDown={onListKeyDown}>
      {options.map((option, index) => {
        const selected = option.value === value;
        const active = index === activeIndex;
        return <li key={option.value} id={`${listboxId}-opt-${index}`} role="option"
          aria-selected={selected}
          className={`custom-select-option${selected ? ' is-selected' : ''}${active ? ' is-active' : ''}`}
          onPointerEnter={() => setActiveIndex(index)}
          onClick={() => selectAt(index)}>
          <span>{option.label}</span>
          {selected && <svg className="custom-select-check" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3.5 8.5l3 3 6-6.5" />
          </svg>}
        </li>;
      })}
    </ul>}
  </div>;
}
