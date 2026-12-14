"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="document-page">
      <div className="document-heading">
        <h1>
          გვერდი ვერ ჩაიტვირთა<span>.</span>
        </h1>
        <p>სცადეთ გვერდის ხელახლა ჩატვირთვა.</p>
        <button className="primary" onClick={reset}>
          ხელახლა ცდა
        </button>
      </div>
    </main>
  );
}
