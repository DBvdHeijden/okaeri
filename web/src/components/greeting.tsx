export function Greeting({ name }: { name: string }) {
  return (
    <header className="mb-5">
      <p className="mb-1.5 font-mono text-[13px] leading-none font-medium tracking-[0.04em] text-muted-foreground" lang="ja">おかえり</p>
      <h1 className="text-2xl leading-tight font-semibold tracking-[-0.02em] text-balance sm:text-[28px]">
        Welcome back{name && <>, <span className="text-warm">{name}</span></>}
      </h1>
      <p className="mt-0.5 text-muted-foreground">{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</p>
    </header>
  );
}
