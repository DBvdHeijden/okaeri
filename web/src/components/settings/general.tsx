import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { SectionProps } from "@/components/settings/settings-dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { LANGUAGES, okaeri, type Settings, type Updates, useLive } from "@/data";
import { go } from "@/lib/address";
import { messageOf } from "@/lib/words";

export function General({ settings, status }: SectionProps) {
  const [name, setName] = useState(settings.name);
  const file = useRef<HTMLInputElement>(null);
  const restore = async (backup: File) => {
    try {
      await okaeri.backup!.import(backup);
      toast("Backup restored");
    } catch (error) {
      toast.error(messageOf(error));
    }
  };
  return (
    <>
      <div className="border-t">
        <Row name="Your name" what="for the greeting">
          <Input
            value={name} maxLength={40} placeholder="Your first name" autoComplete="given-name" aria-label="Your name" className="w-48"
            onChange={(e) => { setName(e.target.value); okaeri.save({ name: e.target.value.trim() }); }}
          />
        </Row>
        <Row name="Languages" what="only sources in these are listed and followed">
          <ToggleGroup
            type="multiple" variant="outline" value={settings.languages} aria-label="Languages"
            onValueChange={(languages) => { if (languages.length) okaeri.save({ languages }); }}
          >
            {Object.entries(LANGUAGES).map(([code, language]) => <ToggleGroupItem key={code} value={code}>{language}</ToggleGroupItem>)}
          </ToggleGroup>
        </Row>
        <Row name="Stories open" what="when you click one">
          <ToggleGroup
            type="single" variant="outline" value={settings.links} aria-label="Stories open"
            onValueChange={(links) => { if (links) okaeri.save({ links: links as Settings["links"] }); }}
          >
            <ToggleGroupItem value="new">in a new tab</ToggleGroupItem>
            <ToggleGroupItem value="same">in this tab</ToggleGroupItem>
          </ToggleGroup>
        </Row>
      </div>
      <div className="mt-8 border-t">
        {okaeri.updates && <Version />}
        {okaeri.backup && (
          <Row name="Backup" what="everything okaeri knows is in this browser only">
            <input ref={file} type="file" accept=".json,.db,.zip" hidden onChange={(e) => { if (e.target.files?.[0]) restore(e.target.files[0]); e.target.value = ""; }} />
            <Button variant="ghost" onClick={() => file.current!.click()}>Restore</Button>
            <Button variant="outline" onClick={download}>Export</Button>
          </Row>
        )}
        {status.rated > 0 && (
          <Row name="History" what="the stories you opened, liked or hid">
            <Confirm label="Clear history" title="Forget every story you opened, liked or hid?" what="Recommended starts from nothing again." onYes={okaeri.clearHistory} />
          </Row>
        )}
        <Row name="Start over" what="resets every setting, and your likes and hides">
          <Confirm label="Start over" title="Reset everything?" what="Your topics, sources and settings go, and so do your likes and hides." onYes={() => { go({ settings: null, tab: null }); okaeri.startOver(); }} />
        </Row>
      </div>
    </>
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
    <Row name="Version" what={asking ? "Looking…" : aboutVersion(updates, slow)}>
      {updates.newer && !updating && (
        <>
          <Button variant="ghost" asChild><a href={`https://github.com/DBvdHeijden/okaeri/releases/tag/${updates.newer}`} target="_blank" rel="noopener">What's new</a></Button>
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

function Row({ name, what, children }: { name: string; what: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b py-2.5">
      <span>
        <span className="font-medium">{name}</span>
        <span className="block text-sm text-muted-foreground">{what}</span>
      </span>
      <span className="flex items-center gap-2">{children}</span>
    </div>
  );
}

function Confirm({ label, title, what, onYes }: { label: string; title: string; what: string; onYes: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild><Button variant="outline">{label}</Button></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{what} This can't be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onYes}>{label}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

async function download() {
  const url = URL.createObjectURL(await okaeri.backup!.export());
  const link = Object.assign(document.createElement("a"), { href: url, download: `okaeri-${new Date().toISOString().slice(0, 10)}.json` });
  link.click();
  URL.revokeObjectURL(url);
}
