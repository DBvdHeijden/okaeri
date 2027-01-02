import { type RefObject, useState } from "react";
import { GAP } from "@/lib/front-page";

// On a phone cards lie in a row, each as wide as the screen, and you swipe from one to the next.
const EDGE_PX = 16; // beside the cards
export const SWIPER = "-mx-4 -mt-1 flex snap-x snap-mandatory gap-5 overflow-x-auto overscroll-x-contain px-4 pt-1 pb-8";
export const SWIPED = "w-full shrink-0 snap-center snap-always"; // a card in it
export const swiperPx = (cardPx: number) => cardPx + 36; // with SWIPER's padding

export function useSwipe(box: RefObject<HTMLDivElement | null>) {
  const [at, setAt] = useState(0); // the card in view
  const step = () => box.current!.clientWidth - 2 * EDGE_PX + GAP;
  return {
    at,
    swipeTo: (n: number, behavior?: ScrollBehavior) => box.current!.scrollTo({ left: n * step(), behavior }),
    onScroll: () => { if (box.current!.clientWidth) setAt(Math.round(box.current!.scrollLeft / step())); },
  };
}
