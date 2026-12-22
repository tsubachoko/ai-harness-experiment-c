import { Link, useSearchParams } from "react-router";

export interface PageInfo {
  number: number;
  limit: number;
  total: number;
}

export function Pagination({ page }: { page: PageInfo }) {
  const [params] = useSearchParams();
  const last = Math.max(1, Math.ceil(page.total / page.limit));
  const linkTo = (number: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(number));
    return `?${next}`;
  };
  return (
    <nav aria-label="ページ" className="pagination">
      <span>全 {page.total} 件</span>
      {last > 1 && (
        <>
          {page.number > 1 && <Link to={linkTo(page.number - 1)}>前へ</Link>}
          <span>
            {page.number} / {last} ページ
          </span>
          {page.number < last && <Link to={linkTo(page.number + 1)}>次へ</Link>}
        </>
      )}
    </nav>
  );
}
