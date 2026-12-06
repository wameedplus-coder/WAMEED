import type { LucideIcon } from "lucide-react";
import { numberLocale } from "../../i18n/runtime";

export type FilterChipTone = "neutral" | "occupied" | "available" | "maintenance";

export const filterChipTones: Record<FilterChipTone, {
  color: string;
  background: string;
  activeBackground: string;
  border: string;
}> = {
  neutral: {
    color: "var(--text-primary)",
    background: "rgba(128,148,170,.09)",
    activeBackground: "rgba(128,148,170,.20)",
    border: "rgba(128,148,170,.32)",
  },
  occupied: {
    color: "#b42318",
    background: "rgba(180,35,24,.09)",
    activeBackground: "rgba(180,35,24,.18)",
    border: "rgba(180,35,24,.32)",
  },
  available: {
    color: "#16803c",
    background: "rgba(22,128,60,.09)",
    activeBackground: "rgba(22,128,60,.18)",
    border: "rgba(22,128,60,.32)",
  },
  maintenance: {
    color: "#87552b",
    background: "rgba(135,85,43,.09)",
    activeBackground: "rgba(135,85,43,.18)",
    border: "rgba(135,85,43,.32)",
  },
};

export type FilterChipOption = {
  value: string;
  label: string;
  count: number;
  icon?: LucideIcon;
  tone?: FilterChipTone;
  color?: string;
  background?: string;
  activeBackground?: string;
  border?: string;
};

type FilterChipBarProps = {
  label: string;
  value: string;
  options: FilterChipOption[];
  onChange: (value: string) => void;
};

export default function FilterChipBar({
  label,
  value,
  options,
  onChange,
}: FilterChipBarProps) {
  return (
    <div className="filter-chip-bar" role="group" aria-label={label}>
      {options.map((option) => {
        const active = value === option.value;
        const tone = filterChipTones[option.tone || "neutral"];
        const color = option.color || tone.color;
        const Icon = option.icon;

        return (
          <button
            key={option.value}
            type="button"
            className="filter-chip"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            style={{
              color,
              backgroundColor: active
                ? option.activeBackground || tone.activeBackground
                : option.background || tone.background,
              borderColor: active ? color : option.border || tone.border,
              boxShadow: active ? `inset 0 0 0 1px ${color}` : "none",
            }}
          >
            {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
            <span>{option.label}</span>
            <span className="filter-chip-count">
              {option.count.toLocaleString(numberLocale())}
            </span>
          </button>
        );
      })}
    </div>
  );
}
