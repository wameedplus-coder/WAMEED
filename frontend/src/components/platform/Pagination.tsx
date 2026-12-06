import { useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { direction, numberLocale, tr } from "../../i18n/runtime";

export type PageSize = 20 | 50 | 100;

type PaginationProps = {
  page: number;
  pageSize: PageSize;
  total: number;
  loading?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: PageSize) => void;
};

export default function Pagination({
  page,
  pageSize,
  total,
  loading = false,
  onPageChange,
  onPageSizeChange,
}: PaginationProps) {
  const [jumpValue, setJumpValue] = useState("");
  const pages = Math.ceil(total / pageSize);
  const currentPage = Math.min(Math.max(page, 1), Math.max(pages, 1));
  const first = total === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const last = Math.min(currentPage * pageSize, total);
  const rtl = direction() === "rtl";
  const number = (value: number) => value.toLocaleString(numberLocale());
  const visiblePages: (number | "gap")[] = [];

  if (pages <= 7) {
    for (let value = 1; value <= pages; value += 1) visiblePages.push(value);
  } else {
    const candidates = [...new Set([1, pages, currentPage - 1, currentPage, currentPage + 1])]
      .filter((value) => value >= 1 && value <= pages)
      .sort((a, b) => a - b);
    candidates.forEach((value, index) => {
      if (index > 0 && value - candidates[index - 1] > 1) visiblePages.push("gap");
      visiblePages.push(value);
    });
  }

  function submitJump(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = Number(jumpValue);
    if (Number.isInteger(target) && target >= 1 && target <= pages) {
      onPageChange(target);
      setJumpValue("");
    }
  }

  return (
    <div className="simple-pagination" dir={direction()}>
      <div className="simple-pagination-size">
        <span>{tr("Records per page")}</span>
        <div className="simple-pagination-sizes">
          {([20, 50, 100] as const).map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={pageSize === size}
              disabled={loading}
              className={pageSize === size ? "is-active" : ""}
              onClick={() => onPageSizeChange(size)}
            >
              {size}
            </button>
          ))}
        </div>
      </div>

      <nav className="simple-pagination-navigation" aria-label={tr("Pagination")}>
        <button type="button" aria-label={tr("Previous")} disabled={loading || currentPage <= 1} onClick={() => onPageChange(currentPage - 1)}>
          {rtl ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
        </button>
        {visiblePages.map((item, index) => item === "gap" ? (
          <span key={`gap-${index}`} aria-hidden="true">…</span>
        ) : (
          <button
            key={item}
            type="button"
            aria-label={`${tr("Page")} ${number(item)}`}
            aria-current={item === currentPage ? "page" : undefined}
            disabled={loading || item === currentPage}
            onClick={() => onPageChange(item)}
          >{number(item)}</button>
        ))}
        <button type="button" aria-label={tr("Next")} disabled={loading || currentPage >= pages} onClick={() => onPageChange(currentPage + 1)}>
          {rtl ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
        </button>
      </nav>

      <form className="simple-pagination-jump" onSubmit={submitJump}>
        <label htmlFor="pagination-jump">{tr("Go to page")}</label>
        <input
          id="pagination-jump"
          type="number"
          min={1}
          max={Math.max(pages, 1)}
          inputMode="numeric"
          value={jumpValue}
          disabled={loading || pages <= 1}
          onChange={(event) => setJumpValue(event.target.value)}
        />
      </form>
      <span className="simple-pagination-total" role="status">
        {tr("Showing")} {number(first)}–{number(last)} {tr("of")} {number(total)}
      </span>
    </div>
  );
}
