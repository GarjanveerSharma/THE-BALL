import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto grid min-h-dvh max-w-xl content-center gap-5 px-5">
      <h1 className="font-display text-3xl">This page does not exist</h1>
      <p className="text-fog">Check the address, or start from one of these pages.</p>
      <div className="flex flex-wrap gap-3">
        <Link href="/playground" className="btn btn-main">Open the playground</Link>
        <Link href="/" className="btn">Go home</Link>
      </div>
    </div>
  );
}
