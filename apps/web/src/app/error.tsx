"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="shell page">
      <h1>Something went wrong.</h1>
      <button className="button" onClick={reset}>Try again</button>
    </main>
  );
}
