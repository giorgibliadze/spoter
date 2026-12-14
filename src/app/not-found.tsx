import Link from "next/link";
export default function NotFound() {
  return (
    <main className="document-page">
      <div className="document-heading">
        <span className="eyebrow">404</span>
        <h1>
          გვერდი ვერ მოიძებნა<span>.</span>
        </h1>
        <p>მითითებული მისამართი არ არსებობს.</p>
        <Link href="/" className="primary">
          ანალიზზე დაბრუნება
        </Link>
      </div>
    </main>
  );
}
