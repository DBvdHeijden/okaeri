import { type ReactNode, useEffect, useState } from "react";
import { Row } from "@/components/settings/row";
import { Button } from "@/components/ui/button";
import { okaeri, type Updates, useLive } from "@/data";

const GITHUB = "https://github.com/DBvdHeijden/okaeri";

export function About() {
  return (
    <>
      {okaeri.updates && <div className="mb-7 border-t"><Version /></div>}
      <div className="max-w-[62ch] space-y-4 text-sm leading-relaxed text-muted-foreground">
        <Part title="What it is">okaeri means something like “welcome back” in Japanese, which seemed to me a very fitting name for a homepage. okaeri is a calm homepage for science and tech news that runs a recommendation engine on your clicking behaviour.</Part>
        <Part title="Why I built it">I think a recommendation engine can be super nice, as long as you stay in control of it. Also, I like to keep up with the latest blogs, feeds, etc., and I was tired of switching tabs and scanning through websites too often.</Part>
        <Part title="Where it runs">The hosted version of okaeri runs on a small PC sitting on my desk (please don’t hack me).</Part>
        <Part title="Who makes it">I’m Douwe, an AI engineer at soev.ai. I’m not active on many socials, but check out my <Out to="https://github.com/DBvdHeijden">GitHub</Out> or <Out to="https://www.linkedin.com/in/douwe-van-der-heijden-a26b18194/">LinkedIn</Out>. Every now and again I write a blog, mainly on open weight models or small experiments, which you can find over at <Out to="https://soev.ai/blog">https://soev.ai/blog</Out>.</Part>
        <Part title="Feedback">Found a bug, or missing a source? <Out to={`${GITHUB}/issues/new/choose`}>Share it on GitHub</Out>. Contributions are also much appreciated!</Part>
        {import.meta.env.VITE_VERSION && <p className="font-mono text-xs">{import.meta.env.VITE_VERSION}</p>}
      </div>
    </>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="font-medium text-foreground">{title}</h3>
      <p>{children}</p>
    </section>
  );
}

function Out({ to, children }: { to: string; children: ReactNode }) {
  return <a href={to} target="_blank" rel="noopener" className="text-foreground underline underline-offset-4">{children}</a>;
}

const SLOW_MS = 180_000;

// The page loads itself again when okaeri is back with the new version.
function Version() {
  const updates = useLive(["updates"], okaeri.updates!.state);
  const [asking, setAsking] = useState(false);
  const [slow, setSlow] = useState(false);
  const updating = updates?.updating;
  useEffect(() => {
    if (!updating) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [updating]);
  if (!updates) return null;
  const check = () => { setAsking(true); okaeri.updates!.check(false).finally(() => setAsking(false)); };
  return (
    <Row name="Version" note={asking ? "Looking…" : aboutVersion(updates, slow)}>
      {updates.newer && !updating && (
        <>
          <Button variant="ghost" asChild><a href={`${GITHUB}/releases/tag/${updates.newer}`} target="_blank" rel="noopener">What's new</a></Button>
          <Button variant="outline" onClick={okaeri.updates!.install}>Update</Button>
        </>
      )}
      {updates.managed && !updates.newer && !updating && <Button variant="outline" disabled={asking} onClick={check}>Check for updates</Button>}
    </Row>
  );
}

function aboutVersion({ version, managed, newer, checked, failed, updating }: Updates, slow: boolean): string {
  if (slow) return "Still updating? Look at: uv run main.py logs";
  if (updating) return `Updating to ${newer}. This page comes back by itself.`;
  if (!managed) return `${version}, a git checkout. Update it with git pull.`;
  if (newer) return `${version}. ${newer} is available.`;
  if (failed) return `${version}. Couldn't reach GitHub to check for a newer one.`;
  return checked ? `${version}, the latest` : version;
}
