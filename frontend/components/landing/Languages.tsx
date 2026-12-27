import { ballStyle } from "@/lib/heat";

const SOON = ["Python", "Java", "Rust", "Go"];

export function Languages() {
  return (
    <section data-stage="languages" className="flex min-h-dvh flex-col items-center justify-center py-28 text-center">
      <h2 className="font-display text-[clamp(1.7rem,3.6vw,3rem)] leading-tight">
        C++ today.
        <br />
        More languages soon.
      </h2>
      <p className="mt-5 max-w-md text-mist/90">
        The same evolution, for the languages you use every day.
      </p>
      <ul className="mt-12 flex flex-wrap items-start justify-center gap-x-6 gap-y-8 sm:gap-x-9">
        <li className="language">
          <span className="language-ball size-32 text-3xl text-deep" style={ballStyle(1)}>C++</span>
          <span className="mt-4 block font-semibold">Ready now</span>
        </li>
        {SOON.map((name) => (
          <li key={name} className="language sm:mt-6">
            <span className="language-ball language-soon size-24 text-base">{name}</span>
            <span className="mt-4 block text-fog">Coming soon</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
