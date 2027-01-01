import { useEffect, useState } from "react";
import { Row } from "@/components/settings/row";
import { Button } from "@/components/ui/button";
import { okaeri, type Updates, useLive } from "@/data";

const GITHUB = "https://github.com/DBvdHeijden/okaeri";

export function About() {
  return (
    <div className="border-t">
      {okaeri.updates && <Version />}
      <Row name="Feedback">
        <Button variant="outline" asChild><a href={`${GITHUB}/issues/new/choose`} target="_blank" rel="noopener">Share it on GitHub</a></Button>
      </Row>
    </div>
  );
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
