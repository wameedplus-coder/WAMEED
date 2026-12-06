import { useId } from "react";
import { RotateCcw, Search, X } from "lucide-react";

type ListSearchBarProps = {
  label: string;
  placeholder: string;
  clearSearchLabel: string;
  clearFiltersLabel: string;
  value: string;
  hasFilters: boolean;
  onChange: (value: string) => void;
  onClearFilters: () => void;
};

export default function ListSearchBar({
  label,
  placeholder,
  clearSearchLabel,
  clearFiltersLabel,
  value,
  hasFilters,
  onChange,
  onClearFilters,
}: ListSearchBarProps) {
  const inputId = useId();

  return (
    <div className="list-search-toolbar">
      <div className="list-search-field">
        <Search size={18} aria-hidden="true" />
        <label className="sr-only" htmlFor={inputId}>{label}</label>
        <input
          id={inputId}
          type="search"
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(event) => onChange(event.target.value)}
        />
        {value && (
          <button
            type="button"
            className="list-search-clear"
            aria-label={clearSearchLabel}
            title={clearSearchLabel}
            onClick={() => onChange("")}
          >
            <X size={17} aria-hidden="true" />
          </button>
        )}
      </div>
      {hasFilters && (
        <button
          type="button"
          className="list-search-reset"
          onClick={onClearFilters}
        >
          <RotateCcw size={15} aria-hidden="true" />
          <span>{clearFiltersLabel}</span>
        </button>
      )}
    </div>
  );
}
