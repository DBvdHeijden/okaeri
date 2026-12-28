import {
  AtomIcon, BabyIcon, BikeIcon, BitcoinIcon, BookOpenIcon, BotIcon, BrainIcon, BriefcaseIcon, Building2Icon,
  CameraIcon, CarIcon, ChartLineIcon, ClapperboardIcon, CloudSunIcon, CodeIcon, CoffeeIcon, CpuIcon, DnaIcon,
  DumbbellIcon, FactoryIcon, FishIcon, FlaskConicalIcon, Gamepad2Icon, GlobeIcon, GraduationCapIcon, HammerIcon,
  HashIcon, HeartPulseIcon, HistoryIcon, HourglassIcon, HouseIcon, LandmarkIcon, LanguagesIcon, LayersIcon, LeafIcon,
  LightbulbIcon, MountainIcon, MusicIcon, NewspaperIcon, PaletteIcon, PawPrintIcon, PlaneIcon, RocketIcon, ScaleIcon, ShieldIcon,
  ShirtIcon, SigmaIcon, SmartphoneIcon, SmileIcon, SwordsIcon, TelescopeIcon, TrainFrontIcon, TrophyIcon,
  UtensilsIcon, WheatIcon, ZapIcon,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { usePaused } from "@/components/topic-text";
import { okaeri, type Topic } from "@/data";
import { cn } from "@/lib/utils";

// The ones in catalog/icons.json, which has what each is about.
const ICONS: Record<string, LucideIcon> = {
  brain: BrainIcon, code: CodeIcon, globe: GlobeIcon, palette: PaletteIcon, smartphone: SmartphoneIcon, cpu: CpuIcon,
  bot: BotIcon, rocket: RocketIcon, telescope: TelescopeIcon, briefcase: BriefcaseIcon, shield: ShieldIcon,
  atom: AtomIcon, sigma: SigmaIcon, dna: DnaIcon, "flask-conical": FlaskConicalIcon, "heart-pulse": HeartPulseIcon,
  dumbbell: DumbbellIcon, smile: SmileIcon, "cloud-sun": CloudSunIcon, leaf: LeafIcon, mountain: MountainIcon, "paw-print": PawPrintIcon,
  fish: FishIcon, zap: ZapIcon, "building-2": Building2Icon, "train-front": TrainFrontIcon, car: CarIcon,
  bike: BikeIcon, plane: PlaneIcon, "chart-line": ChartLineIcon, bitcoin: BitcoinIcon, landmark: LandmarkIcon,
  scale: ScaleIcon, newspaper: NewspaperIcon, trophy: TrophyIcon, "gamepad-2": Gamepad2Icon, music: MusicIcon,
  clapperboard: ClapperboardIcon, "book-open": BookOpenIcon, camera: CameraIcon, utensils: UtensilsIcon,
  coffee: CoffeeIcon, wheat: WheatIcon, "graduation-cap": GraduationCapIcon, baby: BabyIcon, house: HouseIcon,
  hammer: HammerIcon, factory: FactoryIcon, hourglass: HourglassIcon, lightbulb: LightbulbIcon,
  languages: LanguagesIcon, shirt: ShirtIcon, swords: SwordsIcon,
};
const BUILTIN = { all: LayersIcon, history: HistoryIcon };
const found = new Map<string, string | null>(); // so it's there at once the next time

// The icon the model finds closest to a topic. A plain one until it's known, and when none is close.
export function TopicIcon({ topic, className }: { topic: Pick<Topic, "name" | "about"> & Partial<Topic>; className?: string }) {
  const { name, about, builtin } = topic;
  const wanted = usePaused(builtin || !name ? "" : JSON.stringify([name, about]));
  const [, setKnown] = useState("");
  useEffect(() => {
    if (!wanted || found.has(wanted)) return;
    let gone = false;
    const [name, about] = JSON.parse(wanted) as [string, string[]];
    okaeri.icon(name, about).then((icon) => { found.set(wanted, icon); if (!gone) setKnown(wanted); }, () => {}); // no model: it stays plain
    return () => { gone = true; };
  }, [wanted]);
  const icon = found.get(wanted);
  const Icon = builtin ? BUILTIN[builtin] : (icon && ICONS[icon]) || HashIcon;
  return <Icon key={icon} aria-hidden className={cn("size-4 shrink-0 text-muted-foreground duration-300 animate-in fade-in-0", className)} />;
}
